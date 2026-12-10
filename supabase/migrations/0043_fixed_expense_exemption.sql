-- 0043 — "Isento este mês" numa Despesa Programada.
--
-- POR QUÊ: algumas mensalidades ficam isentas num mês por motivos que não dá pra transformar em
-- regra (Unimed isenta um boleto a cada X meses pra quem paga em dia; a anuidade do cartão é
-- isenta quando o gasto passa de R$ X). O usuário quer registrar isso como uma movimentação real
-- de VALOR ZERO vinculada à despesa programada (fixed_expense_id), com o motivo na descrição —
-- assim o mês aparece como resolvido (sai de "Despesas de {mês}" e da projeção do dashboard) e
-- fica um rastro no histórico.
--
-- Valor zero ou negativo continua proibido em qualquer outro caso: a única exceção é uma EXPENSE
-- marcada is_exempt, vinculada a uma despesa programada, com amount exatamente 0. Até aqui isso
-- só era barrado no zod/UI; agora o banco garante (nenhuma linha existente tinha amount <= 0).

alter table public.transactions
  add column is_exempt boolean not null default false;

alter table public.transactions
  add constraint transactions_amount_positive_or_exempt_check
    check (amount > 0 or (is_exempt and amount = 0)),
  add constraint transactions_exempt_shape_check
    check (not is_exempt or (type = 'EXPENSE' and amount = 0));
-- fixed_expense_id NÃO entra no CHECK: ele é ON DELETE SET NULL, e apagar a despesa programada
-- precisa continuar soltando o vínculo (a isenção fica no histórico, só sem despesa associada).
-- O vínculo é garantido na criação, por payFixedExpense.

-- `db push` não recarrega o schema cache do PostgREST (ver 0020).
notify pgrst, 'reload schema';
