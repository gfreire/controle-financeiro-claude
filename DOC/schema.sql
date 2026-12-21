-- ============================================================
-- Controle Financeiro Pessoal — Schema consolidado
-- Baseado no schema real do Supabase (colado pelo usuário) + decisões
-- tomadas na sessão de replanejamento. Mudanças em relação ao original
-- estão marcadas com "-- NOVO" ou "-- ALTERADO".
-- ============================================================

-- ============================================================
-- ENUMS
-- O dump original mostrava "USER-DEFINED" sem revelar o nome/valores
-- do enum. Nomeando explicitamente aqui.
-- ============================================================
CREATE TYPE account_type AS ENUM ('CASH', 'BANK', 'CREDIT_CARD');
CREATE TYPE category_type AS ENUM ('INCOME', 'EXPENSE');
-- RESERVE/REDEEM (0034): aporte/resgate de uma Meta (feature "Goals"). Movem só saldo de conta,
-- NUNCA contam como INCOME/EXPENSE — toda query de analytics restringe `type in ('INCOME','EXPENSE')`.
-- Ver AI_CONTEXT.md "Metas".
CREATE TYPE transaction_type AS ENUM ('INCOME', 'EXPENSE', 'TRANSFER', 'CREDIT_CARD_PAYMENT', 'RESERVE', 'REDEEM');
CREATE TYPE debt_side AS ENUM ('PAYABLE', 'RECEIVABLE');

-- ============================================================
-- PROFILES
-- onboarding_completed: ADICIONADO — "usuário não tem categoria nenhuma" não é
-- um sinal seguro de "precisa fazer onboarding" (ele pode legitimamente
-- escolher zero categorias na primeira vez, ou apagar todas depois), então
-- vira um loop infinito de redirect. Esta flag é a fonte de verdade real.
-- ============================================================
CREATE TABLE public.profiles (
  user_id uuid NOT NULL,
  name text,
  email text,
  phone text,
  onboarding_completed boolean NOT NULL DEFAULT false,
  -- (0047) preferências de interface: { navOrder?: string[], ... } — validado no app (zod)
  preferences jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamp with time zone DEFAULT now(),
  CONSTRAINT profiles_pkey PRIMARY KEY (user_id),
  CONSTRAINT profiles_preferences_object CHECK (jsonb_typeof(preferences) = 'object'),
  CONSTRAINT profiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id)
);

-- Cria a linha de profiles automaticamente quando um usuário se cadastra —
-- ADICIONADO porque um INSERT feito pelo client logo após auth.signUp()
-- esbarra na RLS sempre que o projeto exige confirmação de e-mail (nesse
-- caso signUp() ainda não estabelece sessão, então auth.uid() é null no
-- momento do insert). Uma trigger SECURITY DEFINER não depende do estado da
-- sessão do cliente e funciona igual com ou sem confirmação de e-mail, OAuth
-- futuro, etc.
-- ALTERADO (0025): também cria a conta "Carteira" (CASH, saldo inicial 0) — sem isso um usuário
-- novo terminava o onboarding sem NENHUMA conta cadastrada e não conseguia lançar nada até ir em
-- Contas manualmente. O onboarding só precisa perguntar o saldo real dela depois.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_account_id uuid;
BEGIN
  INSERT INTO public.profiles (user_id, name, email)
  VALUES (NEW.id, NEW.raw_user_meta_data ->> 'name', NEW.email)
  ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.accounts (user_id, type, name)
  VALUES (NEW.id, 'CASH', 'Carteira')
  RETURNING id INTO new_account_id;

  INSERT INTO public.cash_accounts (account_id, initial_balance)
  VALUES (new_account_id, 0);

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Auto-recuperação: contas criadas ANTES desta trigger existir não têm linha
-- em profiles. Em vez de deixar isso quebrar pra sempre, getProfile()
-- (src/services/profile.service.ts) cria a linha sob demanda no primeiro
-- acesso se não encontrar nenhuma — não depende só da trigger.

-- ============================================================
-- FINANCIAL INSTITUTIONS
-- Catálogo global (sem user_id) — bancos disponíveis pra vincular a uma conta.
-- ============================================================
CREATE TABLE public.financial_institutions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL,
  color text,
  created_at timestamp with time zone DEFAULT now(),
  CONSTRAINT financial_institutions_pkey PRIMARY KEY (id)
);

-- ============================================================
-- ACCOUNTS (tabela base + extensões por subtipo)
-- ============================================================
CREATE TABLE public.accounts (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  type account_type NOT NULL,
  name text NOT NULL,
  institution_id uuid,
  color text,
  active boolean DEFAULT true,
  created_at timestamp with time zone DEFAULT now(),
  CONSTRAINT accounts_pkey PRIMARY KEY (id),
  CONSTRAINT accounts_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id),
  CONSTRAINT accounts_institution_id_fkey FOREIGN KEY (institution_id) REFERENCES public.financial_institutions(id)
);

CREATE TABLE public.cash_accounts (
  account_id uuid NOT NULL,
  initial_balance numeric(14,2) DEFAULT 0,
  CONSTRAINT cash_accounts_pkey PRIMARY KEY (account_id),
  CONSTRAINT cash_accounts_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id)
);

CREATE TABLE public.bank_accounts (
  account_id uuid NOT NULL,
  initial_balance numeric(14,2) NOT NULL DEFAULT 0, -- ADICIONADO: sem isso toda conta banco nasce em zero e força um "Ajustar Saldo" imediato
  overdraft_limit numeric(14,2) DEFAULT 0,
  CONSTRAINT bank_accounts_pkey PRIMARY KEY (account_id),
  CONSTRAINT bank_accounts_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id)
);

CREATE TABLE public.credit_cards (
  account_id uuid NOT NULL,
  closing_day integer NOT NULL,   -- dia de fechamento da fatura
  due_day integer NOT NULL,       -- dia de vencimento da fatura
  credit_limit numeric(14,2) NOT NULL CONSTRAINT credit_cards_credit_limit_positive CHECK (credit_limit > 0), -- ALTERADO (0008): obrigatório e sempre > 0; só o EXCESSO de compra contra o limite é soft-enforced na UI, nunca bloqueia o insert; nome da constraint preservado igual ao de 0008_credit_card_limit_required.sql (achado em auditoria 2026-08-23: estava sem nome aqui, gerando um nome diferente do real se o schema fosse recriado do zero a partir deste arquivo)
  CONSTRAINT credit_cards_pkey PRIMARY KEY (account_id),
  CONSTRAINT credit_cards_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id)
);

-- ============================================================
-- CATEGORIES / SUBCATEGORIES
-- is_default: pacote inicial de onboarding (Moradia, Alimentação, Salário, etc.)
--             — o usuário escolhe quais quer, o sistema COPIA (INSERT) pra
--             o user_id dele. Nunca é consultado direto depois disso.
-- is_system: catálogo global PERMANENTE, nunca copiado, disponível direto
--            pra todo usuário pra sempre (query: user_id = auth.uid() OR is_system).
--            Hoje são 8 linhas: Juros (EXPENSE), Rendimentos (INCOME),
--            Ajuste (INCOME + EXPENSE), Estorno (INCOME + EXPENSE, 0019),
--            "Compras retroativas" (INCOME, 0030) e "Pagamento de Cartão"
--            (EXPENSE, 0031). Nenhuma é escolhível em formulário — cada uma
--            é aplicada só pelo seu próprio fluxo. Ver AI_CONTEXT.md.
-- is_default e is_system nunca são true ao mesmo tempo na mesma linha.
-- Não existe FK entre a categoria copiada do usuário e a categoria default
-- que a originou — a cópia no onboarding é um INSERT único, sem vínculo.
--
-- Unicidade de nome é por "árvore", não global:
-- - categories: nome único por (user_id, type) — "Ajuste" pode existir uma
--   vez em INCOME e outra em EXPENSE pro mesmo user_id (inclusive NULL, no
--   catálogo system), mas não duas vezes com o mesmo type.
-- - subcategories: nome único por category_id — "Outros" pode se repetir
--   em categorias diferentes (árvores diferentes), mas não duas vezes na
--   mesma categoria. Nomes semanticamente parecidos mas diferentes (ex.:
--   "iFood" e "Delivery" na mesma categoria) são permitidos — só a
--   igualdade literal do nome é bloqueada.
-- ============================================================
CREATE TABLE public.categories (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid,
  name text NOT NULL,
  type category_type NOT NULL,
  color text NOT NULL,
  icon text,
  is_system boolean DEFAULT false,
  is_default boolean DEFAULT false,
  active boolean DEFAULT true,
  created_at timestamp with time zone DEFAULT now(),
  CONSTRAINT categories_pkey PRIMARY KEY (id),
  CONSTRAINT categories_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id),
  CONSTRAINT categories_user_type_name_unique UNIQUE NULLS NOT DISTINCT (user_id, type, name)
  -- NULLS NOT DISTINCT exige Postgres 15+ (Supabase já roda em 15+ por padrão);
  -- sem isso, várias linhas com user_id NULL do catálogo system não seriam
  -- pegas pela constraint (Postgres trata NULL <> NULL por padrão).
);

CREATE TABLE public.subcategories (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid,
  category_id uuid NOT NULL,
  name text NOT NULL,
  active boolean DEFAULT true,
  created_at timestamp with time zone DEFAULT now(),
  CONSTRAINT subcategories_pkey PRIMARY KEY (id),
  CONSTRAINT subcategories_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id),
  CONSTRAINT subcategories_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.categories(id) ON DELETE CASCADE,
  CONSTRAINT subcategories_category_name_unique UNIQUE (category_id, name)
);
-- Regra de negócio (não é constraint de banco, validar em src/lib/validations):
-- categorias do tipo INCOME não podem ter subcategoria.

-- Seed das categorias globais permanentes (is_system = true) — Juros,
-- Rendimentos, as duas linhas de Ajuste (INCOME/EXPENSE), as duas de Estorno
-- (0019), "Compras retroativas" (0030, só INCOME) e "Pagamento de Cartão"
-- (0031, só EXPENSE) — vive só em seed.sql, não aqui. Manter num único lugar
-- evita duplicidade quando schema e seed rodam juntos (ver ARCHITECTURE.md
-- nota de implementação).

-- ============================================================
-- FIXED EXPENSES (despesas fixas recorrentes — aluguel, streaming, etc.)
-- Existe ANTES de transactions porque transactions referencia esta tabela.
-- ============================================================
-- Exibida na UI como "Despesas Programadas" (ex-"Despesas Fixas", renomeado 2026-08-25) — mesma
-- convenção de display-only rename já usada pro Reservoir/"Receita Programada" (ver AI_CONTEXT.md
-- "Reservoir (Cofre)"): nome/tabela/service internos continuam fixed_expense*.
CREATE TABLE public.fixed_expenses (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  name text NOT NULL,
  amount numeric(14,2) NOT NULL,
  category_id uuid,
  subcategory_id uuid,
  default_account_id uuid,
  due_day integer NOT NULL,
  -- NOVO (0026): janela de competência — start_competence obrigatório, end_competence opcional
  -- (NULL = ainda vigente). Uma despesa só conta em getFixedExpenses(month)/no piso do
  -- orçamento pra um mês M quando start_competence <= M <= (end_competence ou infinito). Toda
  -- despesa pré-existente foi backfilled com start_competence = '1970-01-01' (mesmo sentinela
  -- "desde sempre" de fixed_expense_amount_history.effective_from) e end_competence = NULL,
  -- preservando o comportamento perpétuo que já tinham. Ver AI_CONTEXT.md "Despesas
  -- Programadas — janela de competência".
  start_competence date NOT NULL DEFAULT '1970-01-01',
  end_competence date,
  -- NOVO (0028): sem `active`/soft-delete — excluir uma despesa programada é um DELETE de
  -- verdade. transactions.fixed_expense_id/card_purchases.fixed_expense_id (ON DELETE SET NULL,
  -- abaixo) garantem que a compra/transação real vinculada nunca é apagada, só perde o vínculo —
  -- ver AI_CONTEXT.md "Fixed Expenses" → "Exclusão".
  created_at timestamp with time zone DEFAULT now(),
  CONSTRAINT fixed_expenses_pkey PRIMARY KEY (id),
  CONSTRAINT fixed_expenses_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id),
  CONSTRAINT fixed_expenses_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.categories(id),
  CONSTRAINT fixed_expenses_subcategory_id_fkey FOREIGN KEY (subcategory_id) REFERENCES public.subcategories(id),
  CONSTRAINT fixed_expenses_default_account_id_fkey FOREIGN KEY (default_account_id) REFERENCES public.accounts(id),
  CONSTRAINT fixed_expenses_competence_window_check CHECK (end_competence IS NULL OR end_competence >= start_competence)
);

-- NOVO (0023): fixed_expenses.amount continua existindo como cache do valor MAIS RECENTE (usado
-- pra pré-preencher o form de edição e pelo piso de orçamento em _shared.ts, que só olha pro mês
-- atual/próximo). Mas getFixedExpenses(month), que roda pra qualquer mês incluindo passado,
-- resolve o valor daquele mês específico por aqui — uma despesa fixa editada hoje só muda o que
-- aparece a partir de hoje, nunca retroativo. Ver AI_CONTEXT.md "Despesas fixas — histórico de valor".
CREATE TABLE public.fixed_expense_amount_history (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  fixed_expense_id uuid NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  effective_from date NOT NULL, -- primeiro dia do mês a partir do qual esse valor vale (inclusive)
  created_at timestamp with time zone DEFAULT now(),
  CONSTRAINT fixed_expense_amount_history_pkey PRIMARY KEY (id),
  CONSTRAINT fixed_expense_amount_history_fixed_expense_id_fkey FOREIGN KEY (fixed_expense_id) REFERENCES public.fixed_expenses(id) ON DELETE CASCADE,
  CONSTRAINT fixed_expense_amount_history_unique UNIQUE (fixed_expense_id, effective_from)
);
CREATE INDEX fixed_expense_amount_history_lookup_idx ON public.fixed_expense_amount_history (fixed_expense_id, effective_from DESC);

-- NOVO (0038): recurring_incomes — o espelho de fixed_expenses para entradas previsíveis
-- (salário, mesada). É só um template + checklist do mês: NÃO gera lançamento sintético no
-- dashboard, NÃO projeta em gráfico, NÃO impõe piso de orçamento. O ganho previsível só vira
-- número quando registerReceipt cria a transação INCOME real (ligada por
-- transactions.recurring_income_id). day_of_month 1-28. active = soft-delete (como reservoirs/
-- budgets). category_id é ON DELETE SET NULL (NÃO RESTRICT como fixed_expenses/reservoirs): a
-- receita programada não carrega histórico próprio — o histórico vive nas transações que ela
-- gera, e essas mantêm a categoria delas. Ver AI_CONTEXT.md "Receitas Programadas".
CREATE TABLE public.recurring_incomes (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  name text NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0), -- cache do valor atual (sem histórico por mês na v1)
  day_of_month integer NOT NULL CHECK (day_of_month BETWEEN 1 AND 28),
  default_account_id uuid,
  category_id uuid,
  start_competence date NOT NULL DEFAULT '1970-01-01', -- janela de vigência (primeiro dia do mês)
  end_competence date, -- NULL = ainda vigente
  active boolean NOT NULL DEFAULT true,
  created_at timestamp with time zone DEFAULT now(),
  CONSTRAINT recurring_incomes_pkey PRIMARY KEY (id),
  CONSTRAINT recurring_incomes_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id),
  CONSTRAINT recurring_incomes_default_account_id_fkey FOREIGN KEY (default_account_id) REFERENCES public.accounts(id) ON DELETE SET NULL,
  CONSTRAINT recurring_incomes_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.categories(id) ON DELETE SET NULL,
  CONSTRAINT recurring_incomes_competence_window CHECK (end_competence IS NULL OR end_competence >= start_competence)
);
CREATE INDEX recurring_incomes_user_id_idx ON public.recurring_incomes (user_id);

-- NOVO (0042): reports — relatórios salvos (/reports). Guarda só a definição dos filtros;
-- todo número é recalculado ao abrir. period_preset relativo (start/end só p/ 'custom');
-- card_basis 'competence' (parcelas) | 'purchase' (valor cheio na data da compra). Arrays de ids
-- sem FK de propósito — filtro salvo não é histórico; id inexistente só não casa com nada.
CREATE TABLE public.reports (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  name text NOT NULL,
  period_preset text NOT NULL DEFAULT 'month'
    CHECK (period_preset IN ('month', 'lastMonth', 'last3', 'last6', 'last12', 'year', 'lastYear', 'all', 'custom')),
  period_start date,
  period_end date,
  period_start_today boolean NOT NULL DEFAULT false, -- ponta "hoje" do custom (0044); a data fica NULL
  period_end_today boolean NOT NULL DEFAULT false,
  card_basis text NOT NULL DEFAULT 'competence' CHECK (card_basis IN ('competence', 'purchase')),
  include_projections boolean NOT NULL DEFAULT true,
  category_ids uuid[] NOT NULL DEFAULT '{}',
  subcategory_ids uuid[] NOT NULL DEFAULT '{}',
  account_ids uuid[] NOT NULL DEFAULT '{}',
  description_search text,
  created_at timestamp with time zone DEFAULT now(),
  updated_at timestamp with time zone DEFAULT now(),
  CONSTRAINT reports_pkey PRIMARY KEY (id),
  CONSTRAINT reports_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id),
  CONSTRAINT reports_custom_period CHECK (
    period_preset <> 'custom' OR (
      (period_start IS NOT NULL) <> period_start_today
      AND (period_end IS NOT NULL) <> period_end_today
      AND (period_start IS NULL OR period_end IS NULL OR period_end >= period_start)
    )
  )
);
CREATE INDEX reports_user_id_idx ON public.reports (user_id);

-- ============================================================
-- TRANSACTIONS
-- origin_account_id + destination_account_id no mesmo registro cobrem
-- INCOME (só destino), EXPENSE (só origem), TRANSFER (os dois) e
-- CREDIT_CARD_PAYMENT (origem = conta, destino = cartão).
-- ============================================================
CREATE TABLE public.transactions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  type transaction_type NOT NULL,
  origin_account_id uuid,
  destination_account_id uuid,
  amount numeric(14,2) NOT NULL,
  date date NOT NULL,
  description text,
  category_id uuid,
  subcategory_id uuid,
  is_reservoir boolean DEFAULT false,
  fixed_expense_id uuid, -- NOVO: liga o lançamento real à despesa fixa que ele quita
  refund_of_transaction_id uuid, -- NOVO (0019): rastreabilidade apenas — a transação de RECEITA
                                  -- "Estorno" que devolveu o dinheiro dessa despesa aponta de volta
                                  -- pra ela. Quem de fato reclassifica a despesa é category_id.
  goal_id uuid, -- NOVO (0035): setado só em RESERVE/REDEEM — liga o aporte/resgate à Meta. ON
                -- DELETE SET NULL: apagar a meta deixa o histórico de dinheiro real intacto em
                -- Movimentações, só solta o vínculo. Ver AI_CONTEXT.md "Metas".
  recurring_income_id uuid, -- NOVO (0038): setado na transação INCOME criada por registerReceipt —
                            -- liga o recebimento real à Receita Programada. ON DELETE SET NULL,
                            -- mesma ideia de fixed_expense_id/goal_id. Ver AI_CONTEXT.md "Receitas Programadas".
  is_exempt boolean NOT NULL DEFAULT false, -- NOVO (0043): "Isento este mês" de uma despesa programada —
                                            -- EXPENSE de valor 0 vinculada via fixed_expense_id. A ÚNICA
                                            -- linha que pode ter amount = 0.
  created_at timestamp with time zone DEFAULT now(),
  CONSTRAINT transactions_pkey PRIMARY KEY (id),
  CONSTRAINT transactions_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id),
  CONSTRAINT transactions_origin_account_id_fkey FOREIGN KEY (origin_account_id) REFERENCES public.accounts(id),
  CONSTRAINT transactions_destination_account_id_fkey FOREIGN KEY (destination_account_id) REFERENCES public.accounts(id),
  CONSTRAINT transactions_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.categories(id),
  CONSTRAINT transactions_subcategory_id_fkey FOREIGN KEY (subcategory_id) REFERENCES public.subcategories(id),
  CONSTRAINT transactions_fixed_expense_id_fkey FOREIGN KEY (fixed_expense_id) REFERENCES public.fixed_expenses(id) ON DELETE SET NULL,
  CONSTRAINT transactions_refund_of_transaction_id_fkey FOREIGN KEY (refund_of_transaction_id) REFERENCES public.transactions(id) ON DELETE SET NULL,
  CONSTRAINT transactions_goal_id_fkey FOREIGN KEY (goal_id) REFERENCES public.goals(id) ON DELETE SET NULL,
  CONSTRAINT transactions_recurring_income_id_fkey FOREIGN KEY (recurring_income_id) REFERENCES public.recurring_incomes(id) ON DELETE SET NULL,
  -- NOVO (0043): valor zero/negativo continua proibido; só uma isenção (is_exempt) pode ter amount = 0.
  CONSTRAINT transactions_amount_positive_or_exempt_check CHECK (amount > 0 OR (is_exempt AND amount = 0)),
  CONSTRAINT transactions_exempt_shape_check CHECK (NOT is_exempt OR (type = 'EXPENSE' AND amount = 0))
);

-- ============================================================
-- CREDIT CARD PURCHASES / INSTALLMENTS / PAYMENTS
-- ============================================================
CREATE TABLE public.card_purchases (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  credit_card_id uuid NOT NULL,
  amount numeric(14,2) NOT NULL,
  purchase_date date NOT NULL,
  description text,
  category_id uuid,
  subcategory_id uuid,
  installments integer NOT NULL,
  is_reservoir boolean DEFAULT false,
  fixed_expense_id uuid, -- NOVO (0012): liga a compra (sempre 1x) à despesa fixa que ela quita,
                          -- pra despesas fixas pagas no cartão (ex: streaming na fatura)
  paid_through_competence date, -- NOVO (0014): compra retroativa ("já paguei até este mês") —
                                 -- define quais parcelas geradas nascem com card_installments.paid_before_system = true
  created_at timestamp with time zone DEFAULT now(),
  CONSTRAINT card_purchases_pkey PRIMARY KEY (id),
  CONSTRAINT card_purchases_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id),
  CONSTRAINT card_purchases_credit_card_id_fkey FOREIGN KEY (credit_card_id) REFERENCES public.accounts(id),
  CONSTRAINT card_purchases_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.categories(id),
  CONSTRAINT card_purchases_subcategory_id_fkey FOREIGN KEY (subcategory_id) REFERENCES public.subcategories(id),
  CONSTRAINT card_purchases_fixed_expense_id_fkey FOREIGN KEY (fixed_expense_id) REFERENCES public.fixed_expenses(id) ON DELETE SET NULL
);

CREATE TABLE public.card_installments (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  purchase_id uuid NOT NULL,
  credit_card_id uuid NOT NULL,
  competence date NOT NULL, -- calculada a partir de purchase_date + closing_day/due_day do cartão
  amount numeric(14,2) NOT NULL,
  paid_before_system boolean NOT NULL DEFAULT false, -- NOVO (0014): parcela de compra retroativa
                                                       -- já paga antes do usuário usar o sistema —
                                                       -- some do saldo/fatura em aberto do cartão, mas
                                                       -- continua contando normal em despesa por categoria
  created_at timestamp with time zone DEFAULT now(),
  CONSTRAINT card_installments_pkey PRIMARY KEY (id),
  CONSTRAINT card_installments_purchase_id_fkey FOREIGN KEY (purchase_id) REFERENCES public.card_purchases(id) ON DELETE CASCADE,
  CONSTRAINT card_installments_credit_card_id_fkey FOREIGN KEY (credit_card_id) REFERENCES public.accounts(id)
);
-- installment_number / total_installments não são colunas: dá pra derivar
-- ordenando as parcelas de uma mesma purchase_id por competence (a contagem
-- total já está em card_purchases.installments).

CREATE TABLE public.card_payments (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  credit_card_id uuid NOT NULL,
  account_id uuid NOT NULL,
  transaction_id uuid NOT NULL UNIQUE,
  amount numeric(14,2) NOT NULL,
  payment_date date NOT NULL,
  created_at timestamp with time zone DEFAULT now(),
  CONSTRAINT card_payments_pkey PRIMARY KEY (id),
  CONSTRAINT card_payments_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id),
  CONSTRAINT card_payments_credit_card_id_fkey FOREIGN KEY (credit_card_id) REFERENCES public.accounts(id),
  CONSTRAINT card_payments_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.accounts(id),
  CONSTRAINT card_payments_transaction_id_fkey FOREIGN KEY (transaction_id) REFERENCES public.transactions(id)
);

-- NOVO (0019): card_refunds — um crédito no cartão que reduz o saldo devido exatamente como um
-- pagamento reduziria (mesmas fórmulas de getCardBalanceThroughMonth/getCardTotalCommitted), mas
-- sem conta pagadora real por trás — o crédito veio do lojista/emissor, nunca de uma conta
-- rastreada do usuário. Só estorno integral (constraint UNIQUE em card_purchase_id: uma compra só
-- pode ser estornada uma vez). category_id é sempre a categoria system "Estorno" (INCOME). Ver
-- AI_CONTEXT.md "Estorno".
CREATE TABLE public.card_refunds (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  card_purchase_id uuid, -- NULL = crédito avulso ("Lançar crédito", 0040); set = estorno integral da compra
  credit_card_id uuid NOT NULL,
  category_id uuid NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  refund_date date NOT NULL,      -- data real do crédito
  competence date NOT NULL CHECK (extract(day from competence) = 1), -- 0041 — fatura em que o crédito cai (editável); posiciona o crédito em toda conta do cartão e no dashboard
  description text, -- 0040 — detalhe do crédito avulso
  created_at timestamp with time zone DEFAULT now(),
  CONSTRAINT card_refunds_pkey PRIMARY KEY (id),
  CONSTRAINT card_refunds_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id),
  CONSTRAINT card_refunds_card_purchase_id_fkey FOREIGN KEY (card_purchase_id) REFERENCES public.card_purchases(id) ON DELETE CASCADE,
  CONSTRAINT card_refunds_credit_card_id_fkey FOREIGN KEY (credit_card_id) REFERENCES public.accounts(id),
  CONSTRAINT card_refunds_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.categories(id),
  CONSTRAINT card_refunds_card_purchase_id_key UNIQUE (card_purchase_id)
);

-- ============================================================
-- DEBTS + DEBT_TRANSACTIONS (NOVA TABELA)
-- Espelha o padrão já usado em reservoirs/reservoir_transactions:
-- saldo nunca fica armazenado, é sempre initial_balance + SUM(debt_transactions.amount).
-- amount positivo = aumento da dívida; amount negativo = pagamento/redução.
-- linked_transaction_id só existe quando dinheiro passou de fato por uma
-- conta rastreada (dinheiro em mãos ou PIX) — pagamento direto a terceiro
-- (ex.: pai paga um boleto por você) não gera transaction, só debt_transaction.
-- ============================================================
CREATE TABLE public.debts (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  agent text NOT NULL,
  side debt_side NOT NULL,
  kind text NOT NULL DEFAULT 'PERSONAL' CHECK (kind IN ('PERSONAL', 'OVERDUE_BILL', 'INSTALLMENT_PLAN')), -- NOVO (0021): PERSONAL nunca afeta o dashboard; OVERDUE_BILL/INSTALLMENT_PLAN sempre contam em "Dívidas em aberto", ver AI_CONTEXT.md "Dívidas — subtipos"
  initial_balance numeric(14,2) NOT NULL,
  default_category_id uuid, -- NOVO (0015): pré-preenche (e é sempre sobrescrevível) a categoria de um pagamento registrado contra a dívida
  monthly_amount numeric(14,2), -- NOVO (0021): só INSTALLMENT_PLAN — valor combinado a pagar por mês, obrigatório nesse caso (validado em src/lib/validations/debts.ts, não em CHECK)
  due_day integer CHECK (due_day IS NULL OR (due_day >= 1 AND due_day <= 28)), -- NOVO (0021): só INSTALLMENT_PLAN — dia de vencimento mensal
  start_competence date, -- NOVO (0032): só INSTALLMENT_PLAN — mês de competência inicial (primeiro dia do mês), obrigatório nesse caso (validado em src/lib/validations/debts.ts, não em CHECK). Pagamento aloca por competência do mais antigo pro mais novo (heurística de fatura de cartão); alimenta paidThroughCompetence/scheduleOffset (adiantado/atrasado). Ver AI_CONTEXT.md "Parcelamento Programado — competência e adiantado/atrasado"
  active boolean DEFAULT true,
  created_at timestamp with time zone DEFAULT now(),
  CONSTRAINT debts_pkey PRIMARY KEY (id),
  CONSTRAINT debts_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id),
  CONSTRAINT debts_default_category_id_fkey FOREIGN KEY (default_category_id) REFERENCES public.categories(id)
);
CREATE INDEX IF NOT EXISTS debts_kind_idx ON public.debts (kind);

CREATE TABLE public.debt_transactions ( -- NOVO
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  debt_id uuid NOT NULL,
  amount numeric(14,2) NOT NULL,
  description text,
  linked_transaction_id uuid,
  date date NOT NULL DEFAULT CURRENT_DATE, -- NOVO (0016): editável, independente de created_at
  created_at timestamp with time zone DEFAULT now(),
  CONSTRAINT debt_transactions_pkey PRIMARY KEY (id),
  CONSTRAINT debt_transactions_debt_id_fkey FOREIGN KEY (debt_id) REFERENCES public.debts(id) ON DELETE CASCADE,
  CONSTRAINT debt_transactions_linked_transaction_id_fkey FOREIGN KEY (linked_transaction_id) REFERENCES public.transactions(id) ON DELETE SET NULL
);

-- ============================================================
-- RESERVOIRS + RESERVOIR_TRANSACTIONS
-- amount positivo = acúmulo esperado; amount negativo = saque (valor
-- realmente recebido, que pode diferir do acumulado — a diferença
-- simplesmente permanece no saldo pra próxima conferência).
-- ============================================================
CREATE TABLE public.reservoirs (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  name text NOT NULL,
  category_id uuid,
  subcategory_id uuid,
  default_percentage numeric(5,2), -- NOVO (0010): pré-preenche o % no AccrualDialog
  default_destination_account_id uuid, -- NOVO (0010): pré-preenche a conta no WithdrawalDialog
  active boolean DEFAULT true, -- CORRIGIDO: faltava, inconsistente com accounts/debts (vestigial hoje — reservoirs virou hard-delete, ver ARCHITECTURE.md "Known bugs")
  created_at timestamp with time zone DEFAULT now(),
  CONSTRAINT reservoirs_pkey PRIMARY KEY (id),
  CONSTRAINT reservoirs_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id),
  CONSTRAINT reservoirs_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.categories(id),
  CONSTRAINT reservoirs_subcategory_id_fkey FOREIGN KEY (subcategory_id) REFERENCES public.subcategories(id),
  CONSTRAINT reservoirs_default_destination_account_id_fkey FOREIGN KEY (default_destination_account_id) REFERENCES public.accounts(id),
  CONSTRAINT reservoirs_default_percentage_range CHECK (default_percentage IS NULL OR (default_percentage > 0 AND default_percentage <= 100))
);

CREATE TABLE public.reservoir_transactions (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  reservoir_id uuid NOT NULL,
  amount numeric(14,2) NOT NULL,
  gross_amount numeric(14,2),  -- NOVO: opcional, só em acúmulo; nunca recalculado, sempre digitado
  percentage numeric(5,2),     -- NOVO: opcional, 0-100; par reativo com `amount` quando gross_amount existe
  description text,
  linked_transaction_id uuid,
  linked_card_purchase_id uuid,
  date date NOT NULL DEFAULT CURRENT_DATE, -- NOVO (0011): editável — antes só existia created_at, e o date picker do AccrualDialog era descartado
  created_at timestamp with time zone DEFAULT now(),
  CONSTRAINT reservoir_transactions_pkey PRIMARY KEY (id),
  CONSTRAINT reservoir_transactions_reservoir_id_fkey FOREIGN KEY (reservoir_id) REFERENCES public.reservoirs(id) ON DELETE CASCADE,
  CONSTRAINT reservoir_transactions_linked_transaction_id_fkey FOREIGN KEY (linked_transaction_id) REFERENCES public.transactions(id) ON DELETE SET NULL,
  CONSTRAINT reservoir_transactions_gross_gte_amount CHECK (gross_amount IS NULL OR gross_amount >= amount),
  CONSTRAINT reservoir_transactions_percentage_range CHECK (percentage IS NULL OR (percentage > 0 AND percentage <= 100)),
  CONSTRAINT reservoir_transactions_linked_card_purchase_id_fkey FOREIGN KEY (linked_card_purchase_id) REFERENCES public.card_purchases(id) ON DELETE SET NULL,
  CONSTRAINT reservoir_transactions_one_link_only CHECK (linked_transaction_id IS NULL OR linked_card_purchase_id IS NULL) -- CORRIGIDO: nada impedia os dois setados ao mesmo tempo
);

-- ============================================================
-- GOALS + GOAL_YIELDS (feature "Metas", migrations 0034-0037)
-- Espelho invertido da Receita Programada: dinheiro que o usuário JÁ TEM e separa ativamente
-- rumo a um objetivo. Aporte/resgate = transactions RESERVE/REDEEM (só mexem saldo de conta).
-- Rendimento = goal_yields (RECEITA sintética no dashboard sob "Rendimentos", nunca uma
-- transação real). currentBalance = Σ RESERVE − Σ REDEEM + Σ goal_yields, sempre calculado.
-- Ver AI_CONTEXT.md "Metas".
-- ============================================================
CREATE TABLE public.goals (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  name text NOT NULL,
  goal_target numeric(14,2) NOT NULL CHECK (goal_target > 0), -- o "valor total" do donut, a coisa que se alcança — obrigatório
  start_competence date NOT NULL, -- primeiro dia do mês a partir do qual o cronograma conta
  end_date date, -- OPCIONAL — se preenchido, monthly_contribution é (re)calculado pra concluir a tempo
  monthly_contribution numeric(14,2) CHECK (monthly_contribution IS NULL OR monthly_contribution > 0), -- OPCIONAL — dá pra guardar sem aporte fixo
  anchor_date date NOT NULL, -- início da "perna" atual do cronograma; = start_competence, ou hoje após um "Recalcular"/edição de end_date (snapshot; o ledger nunca é tocado)
  created_at timestamp with time zone DEFAULT now(),
  CONSTRAINT goals_pkey PRIMARY KEY (id),
  CONSTRAINT goals_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id),
  CONSTRAINT goals_end_after_start CHECK (end_date IS NULL OR end_date >= start_competence)
);

CREATE TABLE public.goal_yields (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  goal_id uuid NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0), -- rendimento informado (delta contra o saldo) ou reconhecido no resgate; só positivo na v1
  date date NOT NULL,
  description text,
  origin_redeem_transaction_id uuid, -- NULL = rendimento informado; setado = reconhecido num resgate (cascateia ao apagar aquele REDEEM)
  created_at timestamp with time zone DEFAULT now(),
  CONSTRAINT goal_yields_pkey PRIMARY KEY (id),
  CONSTRAINT goal_yields_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id),
  CONSTRAINT goal_yields_goal_id_fkey FOREIGN KEY (goal_id) REFERENCES public.goals(id) ON DELETE CASCADE,
  CONSTRAINT goal_yields_origin_redeem_transaction_id_fkey FOREIGN KEY (origin_redeem_transaction_id) REFERENCES public.transactions(id) ON DELETE CASCADE
);

-- ============================================================
-- BUDGETS
-- ALTERADO (0045, 2026-12-20): orçamento perpétuo — cada linha vale de start_competence até
-- end_competence (NULL = em diante). Mudar o valor no mês M fecha a linha em M-1 e abre outra a
-- partir de M, então o histórico nunca é reescrito. Substituiu a coluna `month` da 0009 (uma
-- linha por mês, que exigia clonar todo mês). `month` sai na 0046.
-- ============================================================
CREATE TABLE public.budgets (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  category_id uuid,
  subcategory_id uuid,
  amount numeric(14,2) NOT NULL,
  start_competence date NOT NULL, -- 0045: primeiro mês em que este valor vale (1º dia)
  end_competence date, -- 0045: último mês; NULL = em diante. Editar no mês M fecha em M-1 e abre linha nova (não edita o passado)
  active boolean DEFAULT true, -- CORRIGIDO: faltava, mesma inconsistência do reservoirs
  created_at timestamp with time zone DEFAULT now(),
  CONSTRAINT budgets_pkey PRIMARY KEY (id),
  CONSTRAINT budgets_subcategory_id_fkey FOREIGN KEY (subcategory_id) REFERENCES public.subcategories(id),
  CONSTRAINT budgets_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id),
  CONSTRAINT budgets_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.categories(id),
  CONSTRAINT budgets_competence_window CHECK (end_competence IS NULL OR end_competence >= start_competence)
);
-- 0045: orçamento perpétuo (janela start/end, como fixed_expenses). Duas linhas ATIVAS da mesma
-- (usuário, categoria, subcategoria) nunca valem no mesmo mês — EXCLUDE parcial (WHERE active),
-- pelo mesmo motivo do antigo índice único parcial: linhas desativadas ficam pra trás.
CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions;
ALTER TABLE public.budgets
  ADD CONSTRAINT budgets_no_overlap EXCLUDE USING gist (
    user_id WITH =,
    category_id WITH =,
    (coalesce(subcategory_id, '00000000-0000-0000-0000-000000000000'::uuid)) WITH =,
    daterange(start_competence, end_competence, '[]') WITH &&
  ) WHERE (active);
CREATE INDEX IF NOT EXISTS budgets_user_start_idx ON public.budgets (user_id, start_competence);

-- ============================================================
-- ÍNDICES DE PERFORMANCE (migration 0013, 2026-08-10)
-- Postgres nunca indexa FK automaticamente (só PRIMARY KEY/UNIQUE ganham índice de graça) —
-- antes desta migration só existia o índice de budgets acima. Cobrem as colunas que os
-- services de fato filtram/joinam (confirmado grepando .eq()/.gte()/.lte()/.in() em
-- src/services/*.ts): o auth.uid() = user_id de toda RLS, mais os filtros de data/categoria/
-- conta/despesa fixa em cima disso. Com o volume atual de linhas o planner majoritariamente
-- faz seq scan de qualquer forma — não é isto que explica a lentidão percebida hoje (ver
-- getOptionalUser() com React cache() em src/lib/auth/getUser.ts e os loops for-await
-- paralelizados em debts/reservoirs/fixed-expenses/budgets.service.ts) — mas são caminhos de
-- join/filtro reais que degradam conforme o histórico cresce.
-- ============================================================
CREATE INDEX IF NOT EXISTS transactions_user_date_idx ON public.transactions (user_id, date);
CREATE INDEX IF NOT EXISTS transactions_category_id_idx ON public.transactions (category_id) WHERE category_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS transactions_subcategory_id_idx ON public.transactions (subcategory_id) WHERE subcategory_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS transactions_origin_account_id_idx ON public.transactions (origin_account_id) WHERE origin_account_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS transactions_destination_account_id_idx ON public.transactions (destination_account_id) WHERE destination_account_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS transactions_fixed_expense_id_idx ON public.transactions (fixed_expense_id) WHERE fixed_expense_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS transactions_goal_id_idx ON public.transactions (goal_id) WHERE goal_id IS NOT NULL; -- NOVO (0035)
CREATE INDEX IF NOT EXISTS transactions_recurring_income_id_idx ON public.transactions (recurring_income_id) WHERE recurring_income_id IS NOT NULL; -- NOVO (0038)

CREATE INDEX IF NOT EXISTS card_purchases_credit_card_id_idx ON public.card_purchases (credit_card_id);
CREATE INDEX IF NOT EXISTS card_purchases_category_id_idx ON public.card_purchases (category_id) WHERE category_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS card_purchases_subcategory_id_idx ON public.card_purchases (subcategory_id) WHERE subcategory_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS card_purchases_fixed_expense_id_idx ON public.card_purchases (fixed_expense_id) WHERE fixed_expense_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS card_installments_purchase_id_idx ON public.card_installments (purchase_id);
CREATE INDEX IF NOT EXISTS card_installments_credit_card_competence_idx ON public.card_installments (credit_card_id, competence);

CREATE INDEX IF NOT EXISTS reservoir_transactions_reservoir_id_idx ON public.reservoir_transactions (reservoir_id);
CREATE INDEX IF NOT EXISTS debt_transactions_debt_id_idx ON public.debt_transactions (debt_id);

CREATE INDEX IF NOT EXISTS goals_user_id_idx ON public.goals (user_id); -- NOVO (0035)
CREATE INDEX IF NOT EXISTS goal_yields_goal_id_idx ON public.goal_yields (goal_id); -- NOVO (0035)
CREATE INDEX IF NOT EXISTS goal_yields_user_id_idx ON public.goal_yields (user_id); -- NOVO (0035)

CREATE INDEX IF NOT EXISTS fixed_expenses_user_id_idx ON public.fixed_expenses (user_id);
CREATE INDEX IF NOT EXISTS fixed_expenses_category_id_idx ON public.fixed_expenses (category_id) WHERE category_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS fixed_expenses_subcategory_id_idx ON public.fixed_expenses (subcategory_id) WHERE subcategory_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS accounts_user_id_idx ON public.accounts (user_id);
CREATE INDEX IF NOT EXISTS debts_user_id_idx ON public.debts (user_id);
CREATE INDEX IF NOT EXISTS reservoirs_user_id_idx ON public.reservoirs (user_id);

-- NOVO (0019)
CREATE INDEX IF NOT EXISTS card_refunds_credit_card_id_idx ON public.card_refunds (credit_card_id);
CREATE INDEX IF NOT EXISTS card_refunds_refund_date_idx ON public.card_refunds (refund_date);
CREATE INDEX IF NOT EXISTS card_refunds_card_competence_idx ON public.card_refunds (credit_card_id, competence); -- 0041
CREATE INDEX IF NOT EXISTS transactions_refund_of_transaction_id_idx ON public.transactions (refund_of_transaction_id) WHERE refund_of_transaction_id IS NOT NULL;

-- ============================================================
-- POLÍTICA DE DELEÇÃO (CORRIGIDO: estava implícita, agora explícita)
-- - accounts, categories, subcategories, debts, reservoirs, budgets: têm
--   `active`. Preferir desativar (active=false) a apagar de verdade quando já
--   existe histórico ligado — apagar é permitido pelo schema (RESTRICT é o
--   padrão do Postgres), mas services devem preferir updateX({active:false})
--   na prática.
-- - fixed_expenses (NOVO 0028): SEM `active` — excluir é sempre um DELETE de
--   verdade (deliberadamente diferente do resto da lista acima). Não faz
--   sentido "esconder" uma despesa programada excluída, já que
--   transactions.fixed_expense_id/card_purchases.fixed_expense_id (SET NULL,
--   abaixo) já garantem que a compra/transação real vinculada nunca é
--   apagada — só perde o vínculo, ficando livre pra ser relinkada depois via
--   linkExistingTransaction(). Ver AI_CONTEXT.md "Fixed Expenses" → "Exclusão".
-- - card_installments, subcategories, reservoir_transactions,
--   debt_transactions, fixed_expense_amount_history: CASCADE — não têm
--   sentido sem o pai.
-- - reservoir_transactions.linked_*, debt_transactions.linked_transaction_id,
--   transactions.fixed_expense_id, card_purchases.fixed_expense_id: SET NULL —
--   apagar a transaction/compra real ou a despesa fixa não deve travar nem
--   arrastar o outro lado, só solta o link.
-- - category_id/subcategory_id em transactions, card_purchases, budgets,
--   fixed_expenses, reservoirs: DE PROPÓSITO sem ON DELETE (RESTRICT padrão
--   do Postgres). Apagar uma categoria/subcategoria só pode acontecer depois
--   que o app zera essas referências via reassignCategory() — ver
--   "Deleting a category or subcategory" em AI_CONTEXT.md. Nunca trocar isso
--   por CASCADE/SET NULL, senão a deleção vira silenciosa.
-- ============================================================

-- ============================================================
-- ROW LEVEL SECURITY
-- Padrão: tabelas com user_id direto usam auth.uid() = user_id.
-- Tabelas-filha sem user_id próprio (subtipos de account, installments,
-- debt_transactions, reservoir_transactions) verificam via EXISTS na tabela pai.
-- Catálogos globais (financial_institutions, categorias/subcategorias de
-- sistema) têm leitura pública e escrita bloqueada pro cliente.
-- ============================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own profile" ON public.profiles
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

ALTER TABLE public.financial_institutions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "read institutions" ON public.financial_institutions
  FOR SELECT USING (true);

ALTER TABLE public.accounts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own accounts" ON public.accounts
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

ALTER TABLE public.cash_accounts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own cash accounts" ON public.cash_accounts
  FOR ALL USING (EXISTS (SELECT 1 FROM public.accounts a WHERE a.id = cash_accounts.account_id AND a.user_id = auth.uid()));

ALTER TABLE public.bank_accounts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own bank accounts" ON public.bank_accounts
  FOR ALL USING (EXISTS (SELECT 1 FROM public.accounts a WHERE a.id = bank_accounts.account_id AND a.user_id = auth.uid()));

ALTER TABLE public.credit_cards ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own credit cards" ON public.credit_cards
  FOR ALL USING (EXISTS (SELECT 1 FROM public.accounts a WHERE a.id = credit_cards.account_id AND a.user_id = auth.uid()));

ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
CREATE POLICY "read own or system categories" ON public.categories
  FOR SELECT USING (user_id IS NULL OR auth.uid() = user_id);
CREATE POLICY "insert own categories" ON public.categories
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "update own categories" ON public.categories
  FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "delete own categories" ON public.categories
  FOR DELETE USING (auth.uid() = user_id);

ALTER TABLE public.subcategories ENABLE ROW LEVEL SECURITY;
CREATE POLICY "read own or system subcategories" ON public.subcategories
  FOR SELECT USING (user_id IS NULL OR auth.uid() = user_id);
CREATE POLICY "insert own subcategories" ON public.subcategories
  FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "update own subcategories" ON public.subcategories
  FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "delete own subcategories" ON public.subcategories
  FOR DELETE USING (auth.uid() = user_id);

ALTER TABLE public.fixed_expenses ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own fixed expenses" ON public.fixed_expenses
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

ALTER TABLE public.fixed_expense_amount_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own fixed expense amount history" ON public.fixed_expense_amount_history
  FOR ALL USING (EXISTS (SELECT 1 FROM public.fixed_expenses fe WHERE fe.id = fixed_expense_amount_history.fixed_expense_id AND fe.user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.fixed_expenses fe WHERE fe.id = fixed_expense_amount_history.fixed_expense_id AND fe.user_id = auth.uid()));

ALTER TABLE public.recurring_incomes ENABLE ROW LEVEL SECURITY; -- NOVO (0038)
CREATE POLICY "own recurring incomes" ON public.recurring_incomes
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own transactions" ON public.transactions
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

ALTER TABLE public.card_purchases ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own card purchases" ON public.card_purchases
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

ALTER TABLE public.card_installments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own card installments" ON public.card_installments
  FOR ALL USING (EXISTS (SELECT 1 FROM public.card_purchases p WHERE p.id = card_installments.purchase_id AND p.user_id = auth.uid()));

ALTER TABLE public.card_payments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own card payments" ON public.card_payments
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

ALTER TABLE public.card_refunds ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own card refunds" ON public.card_refunds
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

ALTER TABLE public.debts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own debts" ON public.debts
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

ALTER TABLE public.debt_transactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own debt transactions" ON public.debt_transactions
  FOR ALL USING (EXISTS (SELECT 1 FROM public.debts d WHERE d.id = debt_transactions.debt_id AND d.user_id = auth.uid()));

ALTER TABLE public.reservoirs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own reservoirs" ON public.reservoirs
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

ALTER TABLE public.reservoir_transactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own reservoir transactions" ON public.reservoir_transactions
  FOR ALL USING (EXISTS (SELECT 1 FROM public.reservoirs r WHERE r.id = reservoir_transactions.reservoir_id AND r.user_id = auth.uid()));

ALTER TABLE public.goals ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own goals" ON public.goals
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

ALTER TABLE public.goal_yields ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own goal yields" ON public.goal_yields
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

ALTER TABLE public.budgets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own budgets" ON public.budgets
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY; -- NOVO (0042)
CREATE POLICY "own reports" ON public.reports
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
