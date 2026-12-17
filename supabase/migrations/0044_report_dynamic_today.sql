-- Relatórios: "Hoje" no período personalizado, no início e/ou no fim (ex.: 01/03/2026 → hoje).
--
-- Guardar a data do dia em que o relatório foi salvo congelaria o período; a ponta marcada como
-- "hoje" é gravada como um flag (com a data em NULL) e resolvida a cada abertura em
-- reports.service#resolveReportPeriod — mesma ideia dos presets relativos.
--
-- Cada ponta do 'custom' é OU uma data fixa OU "hoje", nunca as duas. A ordem (fim >= início) só
-- dá pra garantir aqui quando as duas são fixas; com "hoje" ela depende do dia da abertura.
alter table public.reports
  add column period_start_today boolean not null default false,
  add column period_end_today boolean not null default false;

alter table public.reports drop constraint reports_custom_period;
alter table public.reports add constraint reports_custom_period check (
  period_preset <> 'custom' or (
    (period_start is not null) <> period_start_today
    and (period_end is not null) <> period_end_today
    and (period_start is null or period_end is null or period_end >= period_start)
  )
);

-- `db push` não recarrega o schema cache do PostgREST (ver 0020).
notify pgrst, 'reload schema';
