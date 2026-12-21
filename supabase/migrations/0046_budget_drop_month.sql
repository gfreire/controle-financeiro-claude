-- 0046 — Contract step of 0045: the code no longer reads or writes `budgets.month` (every
-- budget is a start/end competence window now), so the column and the bridge trigger go.
-- Applied only after the code that uses start_competence/end_competence was deployed.

DROP TRIGGER IF EXISTS budgets_fill_competence_from_month ON public.budgets;
DROP FUNCTION IF EXISTS public.budgets_fill_competence_from_month();
ALTER TABLE public.budgets DROP COLUMN month;

NOTIFY pgrst, 'reload schema';
