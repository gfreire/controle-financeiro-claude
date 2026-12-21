-- 0045 — Orçamentos perpétuos: cada linha de `budgets` vale de `start_competence` até
-- `end_competence` (NULL = em diante), igual às despesas programadas (0026).
--
-- Por quê (decisão do usuário, 2026-12-20, auditoria mobile B6): com uma linha por mês, todo mês
-- novo começava sem orçamento até alguém clonar — e as despesas programadas da categoria sumiam
-- de /budgets nesse mês. Agora um orçamento continua valendo nos meses seguintes. Editar o valor
-- no mês M fecha a linha antiga em M-1 e abre uma nova a partir de M: "não pode editar o passado".
-- Excluir no mês M encerra a linha em M-1 (ou a desativa, se ela começou em M).
--
-- Conversão: por (usuário, categoria, subcategoria), meses seguidos com o mesmo valor viram um
-- período só (a primeira linha fica com o período, as demais são desativadas). O período que
-- termina no último mês planejado pelo usuário fica em aberto (end NULL) — o plano mais recente
-- passa a valer daqui pra frente. Linhas já inativas ficam com start = end = month.
--
-- Expand/contract: `month` continua aqui (só perde o NOT NULL) para o código antigo em produção
-- não quebrar até o deploy; a 0046 o remove.

CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions;

ALTER TABLE public.budgets
  ADD COLUMN start_competence date,
  ADD COLUMN end_competence date;

WITH a AS (
  SELECT b.id, b.user_id, b.category_id, b.subcategory_id, b.amount, b.month,
         lag(b.month) OVER w AS prev_month, lag(b.amount) OVER w AS prev_amount
  FROM public.budgets b
  WHERE b.active
  WINDOW w AS (PARTITION BY b.user_id, b.category_id, b.subcategory_id ORDER BY b.month)
), c AS (
  SELECT a.*,
         sum(CASE WHEN a.prev_month = a.month - interval '1 month' AND a.prev_amount = a.amount THEN 0 ELSE 1 END)
           OVER (PARTITION BY a.user_id, a.category_id, a.subcategory_id ORDER BY a.month) AS island
  FROM a
), d AS (
  SELECT c.*,
         row_number() OVER (PARTITION BY c.user_id, c.category_id, c.subcategory_id, c.island ORDER BY c.month) AS rn,
         min(c.month) OVER (PARTITION BY c.user_id, c.category_id, c.subcategory_id, c.island) AS island_start,
         max(c.month) OVER (PARTITION BY c.user_id, c.category_id, c.subcategory_id, c.island) AS island_end
  FROM c
), last_month AS (
  SELECT user_id, max(month) AS last_month FROM public.budgets WHERE active GROUP BY user_id
)
UPDATE public.budgets b
SET start_competence = CASE WHEN d.rn = 1 THEN d.island_start ELSE b.month END,
    end_competence = CASE
      WHEN d.rn > 1 THEN b.month
      WHEN d.island_end = l.last_month THEN NULL
      ELSE d.island_end
    END,
    active = (d.rn = 1)
FROM d JOIN last_month l ON l.user_id = d.user_id
WHERE b.id = d.id;

UPDATE public.budgets SET start_competence = month, end_competence = month WHERE start_competence IS NULL;

ALTER TABLE public.budgets
  ALTER COLUMN start_competence SET NOT NULL,
  ALTER COLUMN month DROP NOT NULL,
  ADD CONSTRAINT budgets_competence_window CHECK (end_competence IS NULL OR end_competence >= start_competence);

-- Old code still inserting by `month` (until the deploy) gets a one-month row instead of failing.
CREATE OR REPLACE FUNCTION public.budgets_fill_competence_from_month()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.start_competence IS NULL AND NEW.month IS NOT NULL THEN
    NEW.start_competence := NEW.month;
    NEW.end_competence := NEW.month;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER budgets_fill_competence_from_month
  BEFORE INSERT ON public.budgets
  FOR EACH ROW EXECUTE FUNCTION public.budgets_fill_competence_from_month();
-- The NOT NULL check runs after BEFORE triggers, so the trigger above can still fill it in.

DROP INDEX IF EXISTS public.budgets_user_category_subcategory_month_unique;
DROP INDEX IF EXISTS public.budgets_user_month_idx;

-- Two active rows of the same (user, category, subcategory) may never share a month.
ALTER TABLE public.budgets
  ADD CONSTRAINT budgets_no_overlap EXCLUDE USING gist (
    user_id WITH =,
    category_id WITH =,
    (coalesce(subcategory_id, '00000000-0000-0000-0000-000000000000'::uuid)) WITH =,
    daterange(start_competence, end_competence, '[]') WITH &&
  ) WHERE (active);

CREATE INDEX IF NOT EXISTS budgets_user_start_idx ON public.budgets (user_id, start_competence);

NOTIFY pgrst, 'reload schema';
