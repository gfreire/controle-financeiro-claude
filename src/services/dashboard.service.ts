import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { getUser } from "@/lib/auth/getUser";
import { sumMoney, subtractMoney, addMoney, multiplyMoney } from "@/lib/utils/money";
import { monthKey, monthsBetween, formatMonthLabel, addMonthsToIsoDate, startOfMonth, endOfMonth, todayIso } from "@/lib/utils/date";
import { getAccounts } from "./accounts.service";
import { getCardSummary } from "./cards.service";
import { getFixedExpenses } from "./fixed-expenses.service";
import { getDebts } from "./debts.service";
import { getReservedTotal } from "./goals.service";
import type {
  DashboardFilters,
  FinancialSummaryDTO,
  MonthlyEvolutionDTO,
  CategoryDistributionDTO,
  TransactionViewDTO,
  MonthObligationItemDTO,
  MonthObligationsDTO,
  FutureSummaryDTO,
} from "@/types/dto";
import type { AccountType } from "@/types/database";

type Entry = {
  amount: number;
  date: string;
  type: "INCOME" | "EXPENSE";
  categoryId: string | null;
  categoryName: string;
  categoryColor: string;
  categoryIcon: string | null;
  /** Set only on the unpaid-obligation projections — "still to pay", whatever their date. */
  projected?: boolean;
};

/** `descrição contém` → an ILIKE pattern with the user's own `%`/`_`/`\\` escaped. */
function ilikePattern(search: string): string {
  return `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** Same match as `ilikePattern`, client-side (for projected obligations, which aren't a query). */
function descriptionMatches(text: string | null | undefined, search: string | undefined): boolean {
  if (!search) return true;
  return (text ?? "").toLocaleLowerCase("pt-BR").includes(search.toLocaleLowerCase("pt-BR"));
}

/** `obligationsMonth` arg of the public functions: one month, or (reports) an explicit list. */
function toMonthList(arg: string | string[] | undefined): string[] | undefined {
  if (arg === undefined) return undefined;
  return Array.isArray(arg) ? arg : [arg];
}

/**
 * Central aggregation point: pulls from `transactions` (INCOME/EXPENSE only —
 * TRANSFER and CREDIT_CARD_PAYMENT never count as analytics, see
 * AI_CONTEXT.md "Money Reality Rules") and `card_installments` (by
 * competence, never purchase_date). Every chart method below derives from
 * this same entry set so the numbers stay consistent across the dashboard.
 */
async function fetchPeriodEntries(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  filters: DashboardFilters,
  /**
   * When set, the unpaid projected obligations of each listed month ("YYYY-MM") — despesas
   * programadas / INSTALLMENT_PLAN not yet paid, plus OVERDUE_BILL in the current real month —
   * are appended as EXPENSE entries dated `${month}-01`, so they bucket into that month's bar.
   * See `fetchUnpaidObligationEntries`. `getFinancialSummary`/`getCategoryDistribution` pass the
   * single viewed month; `getMonthlyEvolution` passes every month of its 15-month window so every
   * bar uses the same calculation (not just the viewed one).
   */
  obligationsMonths?: string[]
): Promise<Entry[]> {
  const entries: Entry[] = [];
  // "liquid" = only CASH/BANK transactions; "cards" = only card_installments. A plain EXPENSE
  // transaction is never posted against a CREDIT_CARD account (that always flows through
  // card_purchases/card_installments instead), so this cleanly splits the two source queries
  // below without needing per-account-id filtering. See DashboardFilters.source.
  const includeLiquid = filters.source !== "cards";
  const includeCards = filters.source !== "liquid";

  if (includeLiquid) {
    let txQuery = supabase
      .from("transactions")
      .select("amount, date, type, category_id, categories(name, color, icon)")
      .eq("user_id", userId)
      .in("type", ["INCOME", "EXPENSE"])
      .gte("date", filters.periodStart)
      .lte("date", filters.periodEnd);

    if (filters.transactionType) txQuery = txQuery.eq("type", filters.transactionType);
    if (filters.uncategorizedOnly) txQuery = txQuery.is("category_id", null);
    else if (filters.categories?.length) txQuery = txQuery.in("category_id", filters.categories);
    if (filters.subcategories?.length) txQuery = txQuery.in("subcategory_id", filters.subcategories);
    if (filters.descriptionSearch) txQuery = txQuery.ilike("description", ilikePattern(filters.descriptionSearch));
    if (filters.accounts?.length) {
      const list = filters.accounts.join(",");
      txQuery = txQuery.or(`origin_account_id.in.(${list}),destination_account_id.in.(${list})`);
    }

    const { data: transactionsData, error: txError } = await txQuery;
    if (txError) throw new Error(txError.message);
    const transactions = (transactionsData ?? []) as unknown as Array<{
      amount: number;
      date: string;
      type: "INCOME" | "EXPENSE";
      category_id: string | null;
      categories: { name: string; color: string; icon: string | null } | null;
    }>;

    for (const row of transactions) {
      entries.push({
        amount: row.amount,
        date: row.date,
        type: row.type,
        categoryId: row.category_id,
        categoryName: row.categories?.name ?? "Sem categoria",
        categoryColor: row.categories?.color ?? "#98989b",
        categoryIcon: row.categories?.icon ?? null,
      });
    }
  }

  // Card installments are always EXPENSE — skip entirely when the caller asked for INCOME only.
  // cardBasis "purchase" (reports only): each purchase counts once, at its full amount, on its
  // purchase_date — instead of each installment on its competence.
  const purchaseBasis = filters.cardBasis === "purchase";
  if (includeCards && filters.transactionType !== "INCOME") {
    let purchaseQuery = supabase
      .from("card_purchases")
      .select("id, amount, purchase_date, category_id, credit_card_id, categories(name, color, icon)")
      .eq("user_id", userId);
    if (filters.uncategorizedOnly) purchaseQuery = purchaseQuery.is("category_id", null);
    else if (filters.categories?.length) purchaseQuery = purchaseQuery.in("category_id", filters.categories);
    if (filters.subcategories?.length) purchaseQuery = purchaseQuery.in("subcategory_id", filters.subcategories);
    if (filters.accounts?.length) purchaseQuery = purchaseQuery.in("credit_card_id", filters.accounts);
    if (filters.descriptionSearch) purchaseQuery = purchaseQuery.ilike("description", ilikePattern(filters.descriptionSearch));
    if (purchaseBasis) purchaseQuery = purchaseQuery.gte("purchase_date", filters.periodStart).lte("purchase_date", filters.periodEnd);

    const { data: purchasesData, error: purchaseError } = await purchaseQuery;
    if (purchaseError) throw new Error(purchaseError.message);
    const purchases = (purchasesData ?? []) as unknown as Array<{
      id: string;
      amount: number;
      purchase_date: string;
      category_id: string | null;
      credit_card_id: string;
      categories: { name: string; color: string; icon: string | null } | null;
    }>;

    if (purchaseBasis) {
      for (const purchase of purchases) {
        entries.push({
          amount: purchase.amount,
          date: purchase.purchase_date,
          type: "EXPENSE",
          categoryId: purchase.category_id,
          categoryName: purchase.categories?.name ?? "Sem categoria",
          categoryColor: purchase.categories?.color ?? "#98989b",
          categoryIcon: purchase.categories?.icon ?? null,
        });
      }
    }

    const purchaseById = new Map(purchases.map((p) => [p.id, p]));
    const purchaseIds = [...purchaseById.keys()];

    if (!purchaseBasis && purchaseIds.length) {
      const { data: installments, error: installmentError } = await supabase
        .from("card_installments")
        .select("amount, competence, purchase_id")
        .in("purchase_id", purchaseIds)
        .gte("competence", filters.periodStart)
        .lte("competence", filters.periodEnd);
      if (installmentError) throw new Error(installmentError.message);

      for (const row of installments ?? []) {
        const purchase = purchaseById.get(row.purchase_id);
        entries.push({
          amount: row.amount,
          date: row.competence,
          type: "EXPENSE",
          categoryId: purchase?.category_id ?? null,
          categoryName: purchase?.categories?.name ?? "Sem categoria",
          categoryColor: purchase?.categories?.color ?? "#98989b",
          categoryIcon: purchase?.categories?.icon ?? null,
        });
      }
    }
  }

  // Card refunds (AI_CONTEXT.md "Estorno") — a credit against the card's balance, always tagged
  // with its real INCOME system category ("Estorno" or "Crédito no Cartão"), counted in the
  // competence of the invoice it landed on (card_refunds.competence, migration 0041 — same
  // "card analytics use competence" rule as installments), never the original purchase's. Unlike retroactive/paid-before-system
  // income below, this always has a real categoryId, so it's folded directly into `entries` instead
  // of a separate computed-only bucket — category charts can show "Estorno" like any other income.
  // Skipped for uncategorizedOnly/subcategory filters since a refund never matches either.
  if (includeCards && filters.transactionType !== "EXPENSE" && !filters.uncategorizedOnly && !filters.subcategories?.length) {
    // Purchase basis dates a refund on the day it happened (refund_date), not its invoice.
    const refundDateColumn = purchaseBasis ? "refund_date" : "competence";
    let refundQuery = supabase
      .from("card_refunds")
      .select("amount, competence, refund_date, category_id, credit_card_id, categories(name, color, icon)")
      .eq("user_id", userId)
      .gte(refundDateColumn, filters.periodStart)
      .lte(refundDateColumn, filters.periodEnd);
    if (filters.categories?.length) refundQuery = refundQuery.in("category_id", filters.categories);
    if (filters.accounts?.length) refundQuery = refundQuery.in("credit_card_id", filters.accounts);
    if (filters.descriptionSearch) refundQuery = refundQuery.ilike("description", ilikePattern(filters.descriptionSearch));

    const { data: refundsData, error: refundError } = await refundQuery;
    if (refundError) throw new Error(refundError.message);
    const refunds = (refundsData ?? []) as unknown as Array<{
      amount: number;
      competence: string;
      refund_date: string;
      category_id: string;
      categories: { name: string; color: string; icon: string | null } | null;
    }>;
    for (const row of refunds) {
      entries.push({
        amount: row.amount,
        date: purchaseBasis ? row.refund_date : row.competence,
        type: "INCOME",
        categoryId: row.category_id,
        categoryName: row.categories?.name ?? "Estorno",
        categoryColor: row.categories?.color ?? "#0ea5e9",
        categoryIcon: row.categories?.icon ?? null,
      });
    }
  }

  // Backfilled/retroactive card purchases: installments flagged `paid_before_system` were settled
  // outside the system with real money but no tracked source (see AI_CONTEXT.md "Compras
  // retroativas"). They already count as EXPENSE normally through the card_installments block
  // above — no flag filter there. Their amount ALSO counts as INCOME for their competence month,
  // now bucketed under the `is_system` "Compras retroativas" INCOME category (migration 0030) the
  // same way "Estorno"/"Ajuste" income carries a real system category. Before 0030 this was a
  // computed-only figure fed straight into getFinancialSummary/getMonthlyEvolution and kept out
  // of the category charts entirely; folding it into `entries` here is what makes the income
  // donut/bars reconcile with the monthly-evolution income total.
  // Same guards as the refund block (income side only; a retroactive-income entry never matches
  // an uncategorized or subcategory filter). The category filter now matches the system category
  // id, not the purchase's own EXPENSE category — filtering the dashboard by a spending category
  // no longer pulls in that category's retroactive income, and filtering by "Compras retroativas"
  // shows all of it, consistent with treating it as a real INCOME category.
  const wantsRetroactiveIncome =
    includeCards &&
    filters.transactionType !== "EXPENSE" &&
    !filters.uncategorizedOnly &&
    !filters.subcategories?.length &&
    !filters.descriptionSearch;

  if (wantsRetroactiveIncome) {
    const retroCategory = await getRetroactiveIncomeCategory();
    if (!filters.categories?.length || filters.categories.includes(retroCategory.id)) {
      let retroPurchaseQuery = supabase.from("card_purchases").select("id, credit_card_id, purchase_date").eq("user_id", userId);
      if (filters.accounts?.length) retroPurchaseQuery = retroPurchaseQuery.in("credit_card_id", filters.accounts);
      // Purchase basis: the retroactive income follows the purchase onto its purchase_date too,
      // so it keeps offsetting the (full-amount) expense of the same purchase.
      if (purchaseBasis) retroPurchaseQuery = retroPurchaseQuery.gte("purchase_date", filters.periodStart).lte("purchase_date", filters.periodEnd);

      const { data: retroPurchasesData, error: retroPurchaseError } = await retroPurchaseQuery;
      if (retroPurchaseError) throw new Error(retroPurchaseError.message);
      const retroPurchaseDate = new Map((retroPurchasesData ?? []).map((p) => [p.id as string, p.purchase_date as string]));
      const retroPurchaseIds = [...retroPurchaseDate.keys()];

      if (retroPurchaseIds.length) {
        let retroInstallmentQuery = supabase
          .from("card_installments")
          .select("amount, competence, purchase_id")
          .in("purchase_id", retroPurchaseIds)
          .eq("paid_before_system", true);
        if (!purchaseBasis) {
          retroInstallmentQuery = retroInstallmentQuery.gte("competence", filters.periodStart).lte("competence", filters.periodEnd);
        }
        const { data: retroInstallments, error: retroInstallmentError } = await retroInstallmentQuery;
        if (retroInstallmentError) throw new Error(retroInstallmentError.message);

        for (const row of retroInstallments ?? []) {
          entries.push({
            amount: row.amount,
            date: purchaseBasis ? (retroPurchaseDate.get(row.purchase_id) ?? row.competence) : row.competence,
            type: "INCOME",
            categoryId: retroCategory.id,
            categoryName: retroCategory.name,
            categoryColor: retroCategory.color,
            categoryIcon: retroCategory.icon,
          });
        }
      }
    }
  }

  // Goal yields (AI_CONTEXT.md "Metas") — rendimento de uma Meta. Real earned money, but it lives
  // in `goal_yields`, not a real `transactions` row (the money is "in the goal", not a tracked
  // account) — so it's emitted here as synthetic INCOME under the existing `is_system`
  // "Rendimentos" category, exactly like "Compras retroativas" above. No account of its own, so
  // an account filter excludes it; the category filter matches the "Rendimentos" id.
  const wantsGoalYieldIncome =
    includeLiquid &&
    filters.transactionType !== "EXPENSE" &&
    !filters.uncategorizedOnly &&
    !filters.subcategories?.length &&
    !filters.accounts?.length &&
    !filters.descriptionSearch;

  if (wantsGoalYieldIncome) {
    const rendimentos = await getRendimentosCategory();
    if (!filters.categories?.length || filters.categories.includes(rendimentos.id)) {
      const { data: goalYields, error: goalYieldError } = await supabase
        .from("goal_yields")
        .select("amount, date")
        .eq("user_id", userId)
        .gte("date", filters.periodStart)
        .lte("date", filters.periodEnd);
      if (goalYieldError) throw new Error(goalYieldError.message);

      for (const row of goalYields ?? []) {
        entries.push({
          amount: row.amount,
          date: row.date,
          type: "INCOME",
          categoryId: rendimentos.id,
          categoryName: rendimentos.name,
          categoryColor: rendimentos.color,
          categoryIcon: rendimentos.icon,
        });
      }
    }
  }

  if (obligationsMonths?.length) {
    entries.push(...(await fetchUnpaidObligationEntries(supabase, filters, obligationsMonths)));
  }

  return entries;
}

/**
 * Per-month unpaid fixed-expense projections for a whole span of months, in a fixed handful of
 * queries — the batched equivalent of calling `getFixedExpenses(month)` once per month, which
 * the 15-month evolution window made far too slow. Mirrors `getFixedExpenses` exactly on the
 * three things that matter here: the competence-window filter (`start_competence <= monthStart
 * <= end_competence`), the `fixed_expense_amount_history` resolution (latest `effective_from <=
 * monthStart`, falling back to `fixed_expenses.amount`), and `isPaidThisMonth` (a linked real
 * transaction dated in the month, or a linked card installment with competence in the month).
 * An expense already paid for a month is omitted for that month.
 */
async function fetchUnpaidFixedExpensesByMonth(
  supabase: Awaited<ReturnType<typeof createClient>>,
  months: string[]
): Promise<Array<{ month: string; amount: number; categoryId: string | null; subcategoryId: string | null; label: string }>> {
  if (!months.length) return [];
  const user = await getUser();

  const { data: fixedExpensesData, error: feError } = await supabase
    .from("fixed_expenses")
    .select("id, name, amount, category_id, subcategory_id, start_competence, end_competence")
    .eq("user_id", user.id);
  if (feError) throw new Error(feError.message);
  const fixedExpenses = (fixedExpensesData ?? []) as Array<{
    id: string;
    name: string;
    amount: number;
    category_id: string | null;
    subcategory_id: string | null;
    start_competence: string;
    end_competence: string | null;
  }>;
  if (!fixedExpenses.length) return [];

  const feIds = fixedExpenses.map((f) => f.id);
  const windowStart = `${months[0]}-01`;
  const windowEnd = endOfMonth(`${months[months.length - 1]}-01`);

  const [historyRes, linkedTxRes, purchasesRes] = await Promise.all([
    supabase
      .from("fixed_expense_amount_history")
      .select("fixed_expense_id, amount, effective_from")
      .in("fixed_expense_id", feIds)
      .order("effective_from", { ascending: false }),
    supabase
      .from("transactions")
      .select("fixed_expense_id, date")
      .in("fixed_expense_id", feIds)
      .gte("date", windowStart)
      .lte("date", windowEnd),
    supabase.from("card_purchases").select("id, fixed_expense_id").in("fixed_expense_id", feIds),
  ]);
  if (historyRes.error) throw new Error(historyRes.error.message);
  if (linkedTxRes.error) throw new Error(linkedTxRes.error.message);
  if (purchasesRes.error) throw new Error(purchasesRes.error.message);

  const purchaseToFe = new Map(
    ((purchasesRes.data ?? []) as Array<{ id: string; fixed_expense_id: string | null }>)
      .filter((p) => p.fixed_expense_id)
      .map((p) => [p.id, p.fixed_expense_id as string])
  );
  let installments: Array<{ purchase_id: string; competence: string }> = [];
  if (purchaseToFe.size) {
    const { data, error } = await supabase
      .from("card_installments")
      .select("purchase_id, competence")
      .in("purchase_id", [...purchaseToFe.keys()])
      .gte("competence", windowStart)
      .lte("competence", windowEnd);
    if (error) throw new Error(error.message);
    installments = (data ?? []) as Array<{ purchase_id: string; competence: string }>;
  }

  // "{feId}|{YYYY-MM}" is present when that fixed expense has a real payment landing in that month.
  const paidKeys = new Set<string>();
  for (const t of (linkedTxRes.data ?? []) as Array<{ fixed_expense_id: string | null; date: string }>) {
    if (t.fixed_expense_id) paidKeys.add(`${t.fixed_expense_id}|${monthKey(t.date)}`);
  }
  for (const inst of installments) {
    const feId = purchaseToFe.get(inst.purchase_id);
    if (feId) paidKeys.add(`${feId}|${monthKey(inst.competence)}`);
  }

  const historyByFe = new Map<string, Array<{ amount: number; effective_from: string }>>();
  for (const row of (historyRes.data ?? []) as Array<{ fixed_expense_id: string; amount: number; effective_from: string }>) {
    const arr = historyByFe.get(row.fixed_expense_id) ?? [];
    arr.push({ amount: row.amount, effective_from: row.effective_from });
    historyByFe.set(row.fixed_expense_id, arr);
  }
  const plannedFor = (fe: { id: string; amount: number }, monthStart: string): number =>
    historyByFe.get(fe.id)?.find((r) => r.effective_from <= monthStart)?.amount ?? fe.amount;

  const out: Array<{ month: string; amount: number; categoryId: string | null; subcategoryId: string | null; label: string }> = [];
  for (const month of months) {
    const monthStart = `${month}-01`;
    for (const fe of fixedExpenses) {
      if (fe.start_competence > monthStart) continue;
      if (fe.end_competence && fe.end_competence < monthStart) continue;
      if (paidKeys.has(`${fe.id}|${month}`)) continue;
      out.push({
        month,
        amount: plannedFor(fe, monthStart),
        categoryId: fe.category_id,
        subcategoryId: fe.subcategory_id,
        label: fe.name,
      });
    }
  }
  return out;
}

/**
 * Unpaid projected obligations for each listed month, returned as EXPENSE `Entry`s dated
 * `${month}-01` so they flow into the dashboard's expense totals (DESPESAS card, Balanço Mensal,
 * "Despesas por categoria" donut, and every bar of Evolução mensal) exactly like a real
 * transaction would.
 *
 * Mirrors the "Despesas do mês" card's rule (`getCurrentMonthObligations`): per month, every
 * despesa programada not yet paid that month (`plannedAmount`), every INSTALLMENT_PLAN debt
 * whose competence for that month isn't covered by payments (`monthlyAmount`). This is a
 * deliberate, documented break from "Money Reality Rules" for the dashboard's expense side —
 * decided 2026-08-28, extended to every evolution bar 2026-09-06, see AI_CONTEXT.md "Despesas do
 * mês (dashboard)".
 *
 * OVERDUE_BILL is a one-off lump (`remainingBalance`, no competence concept), so it's projected
 * only into the current real month among `months` — repeating it in every bar would just add the
 * same figure 15 times.
 *
 * Card invoices are NOT projected here — real `card_installments` already carry the full invoice
 * by competence, paid or not, so the DESPESAS card ends up reconciling exactly with the
 * "Despesas do mês" card's `total`.
 *
 * Skipped whenever a filter makes a projection meaningless: an account filter (a projection
 * isn't posted against any account), the expense-source toggle set to liquid/cards, or an
 * INCOME-only view. The category / subcategory / uncategorized filters are honoured the same way
 * the real-entry queries are (debts have no subcategory, so a subcategory filter drops them).
 */
async function fetchUnpaidObligationEntries(
  supabase: Awaited<ReturnType<typeof createClient>>,
  filters: DashboardFilters,
  months: string[]
): Promise<Entry[]> {
  if (filters.transactionType === "INCOME") return [];
  if (filters.accounts?.length) return [];
  if (filters.source === "liquid" || filters.source === "cards") return [];
  if (!months.length) return [];

  const currentMonth = monthKey(todayIso());

  // Fixed expenses per month come from one batched query set (not 15 × `getFixedExpenses`, which
  // made the evolution window's dashboard load take 6-12s); `getDebts()` is month-independent.
  const [fixedRaws, debts] = await Promise.all([
    fetchUnpaidFixedExpensesByMonth(supabase, months),
    getDebts(),
  ]);

  type Raw = { month: string; amount: number; categoryId: string | null; subcategoryId: string | null; label: string };
  const raws: Raw[] = [...fixedRaws];

  for (const month of months) {
    for (const debt of debts) {
      if (debt.side !== "PAYABLE" || debt.kind === "PERSONAL") continue;
      if (debt.kind === "INSTALLMENT_PLAN") {
        // Competence-anchored, not calendar-month: an installment counts as owed for `month` only
        // once the plan has started and that competence isn't already covered by payments
        // (oldest-first). See AI_CONTEXT.md "Parcelamento Programado — competência e adiantado/atrasado".
        if (debt.startCompetence && month < debt.startCompetence) continue;
        if (debt.paidThroughCompetence && month <= debt.paidThroughCompetence) continue;
        raws.push({ month, amount: debt.monthlyAmount ?? debt.remainingBalance, categoryId: debt.defaultCategoryId ?? null, subcategoryId: null, label: debt.agent });
      } else if (month === currentMonth) {
        // OVERDUE_BILL — a single outstanding lump; projected only into the current real month.
        raws.push({ month, amount: debt.remainingBalance, categoryId: debt.defaultCategoryId ?? null, subcategoryId: null, label: debt.agent });
      }
    }
  }

  let filtered = raws.filter((r) => r.amount > 0 && descriptionMatches(r.label, filters.descriptionSearch));
  if (filters.uncategorizedOnly) filtered = filtered.filter((r) => r.categoryId === null);
  else if (filters.categories?.length) filtered = filtered.filter((r) => r.categoryId !== null && filters.categories!.includes(r.categoryId));
  if (filters.subcategories?.length) filtered = filtered.filter((r) => r.subcategoryId !== null && filters.subcategories!.includes(r.subcategoryId));
  if (!filtered.length) return [];

  const catIds = [...new Set(filtered.map((r) => r.categoryId).filter((v): v is string => v !== null))];
  const catById = new Map<string, { name: string; color: string; icon: string | null }>();
  if (catIds.length) {
    const { data, error } = await supabase.from("categories").select("id, name, color, icon").in("id", catIds);
    if (error) throw new Error(error.message);
    for (const c of (data ?? []) as Array<{ id: string; name: string; color: string; icon: string | null }>) {
      catById.set(c.id, { name: c.name, color: c.color, icon: c.icon });
    }
  }

  return filtered.map((r) => {
    const cat = r.categoryId ? catById.get(r.categoryId) : undefined;
    return {
      amount: r.amount,
      date: `${r.month}-01`,
      type: "EXPENSE" as const,
      categoryId: r.categoryId,
      categoryName: cat?.name ?? "Sem categoria",
      categoryColor: cat?.color ?? "#98989b",
      categoryIcon: cat?.icon ?? null,
      projected: true,
    };
  });
}

/**
 * The `is_system` INCOME category that retroactive/`paid_before_system` installment income is
 * bucketed under (migration 0030) — mirrors how `getEstornoCategoryIds` resolves the "Estorno"
 * pair. Cached for the request: `fetchPeriodEntries` runs once per dashboard service call and a
 * single dashboard render calls several of them.
 */
const getRetroactiveIncomeCategory = cache(async (): Promise<{
  id: string;
  name: string;
  color: string;
  icon: string | null;
}> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("categories")
    .select("id, name, color, icon")
    .eq("is_system", true)
    .eq("name", "Compras retroativas")
    .eq("type", "INCOME")
    .single();
  if (error) throw new Error(error.message);
  return data as { id: string; name: string; color: string; icon: string | null };
});

/** The `is_system` "Rendimentos" INCOME category — goal yields (AI_CONTEXT.md "Metas") are
 * bucketed under it as synthetic income, same shape as `getRetroactiveIncomeCategory`. */
const getRendimentosCategory = cache(async (): Promise<{
  id: string;
  name: string;
  color: string;
  icon: string | null;
}> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("categories")
    .select("id, name, color, icon")
    .eq("is_system", true)
    .eq("name", "Rendimentos")
    .eq("type", "INCOME")
    .single();
  if (error) throw new Error(error.message);
  return data as { id: string; name: string; color: string; icon: string | null };
});

export async function getFinancialSummary(
  filters: DashboardFilters,
  /** One month (dashboard) or an explicit list (reports) whose unpaid obligations get projected. */
  obligationsMonth?: string | string[]
): Promise<FinancialSummaryDTO> {
  const supabase = await createClient();
  const user = await getUser();
  const entries = await fetchPeriodEntries(supabase, user.id, filters, toMonthList(obligationsMonth));

  const income = sumMoney(entries.filter((e) => e.type === "INCOME").map((e) => e.amount));
  const expense = sumMoney(entries.filter((e) => e.type === "EXPENSE").map((e) => e.amount));

  const accounts = await getAccounts();
  const relevantAccounts = filters.accounts?.length ? accounts.filter((a) => filters.accounts!.includes(a.id)) : accounts;
  const liquidAccounts = relevantAccounts.filter((a) => a.type !== "CREDIT_CARD");
  const balance = sumMoney(liquidAccounts.map((a) => a.balance));

  const adjustmentTotal = sumMoney(entries.filter((e) => e.categoryName === "Ajuste").map((e) => e.amount));
  const refundTotal = sumMoney(entries.filter((e) => e.categoryName === "Estorno").map((e) => e.amount));
  const retroactiveIncomeTotal = sumMoney(
    entries.filter((e) => e.categoryName === "Compras retroativas").map((e) => e.amount)
  );
  const reservedTotal = await getReservedTotal();
  return {
    balance,
    income,
    expense,
    result: subtractMoney(income, expense),
    // Absolute R$ values, not % shares — the dashboard badges show currency now (2026-08-28),
    // percentages were hard to parse at a glance.
    adjustmentAmount: adjustmentTotal,
    retroactiveIncomeAmount: retroactiveIncomeTotal,
    refundAmount: refundTotal,
    reservedTotal,
  };
}

/**
 * Reports only — the part of the period's figures that hasn't happened yet: entries dated after
 * today (future card installments by competence, future-dated transactions) plus every projected
 * unpaid obligation (an obligation is "still to pay" even when its month is the current one).
 * Already included in getFinancialSummary's totals — this just singles it out ("ainda vai
 * entrar / sair R$ X"). Same filters/projection months as the report's summary.
 */
export async function getFutureSummary(
  filters: DashboardFilters,
  obligationsMonth?: string | string[]
): Promise<FutureSummaryDTO> {
  const supabase = await createClient();
  const user = await getUser();
  const today = todayIso();
  const entries = (await fetchPeriodEntries(supabase, user.id, filters, toMonthList(obligationsMonth))).filter(
    (e) => e.projected || e.date > today
  );
  const income = sumMoney(entries.filter((e) => e.type === "INCOME").map((e) => e.amount));
  const expense = sumMoney(entries.filter((e) => e.type === "EXPENSE").map((e) => e.amount));
  return { income, expense, result: subtractMoney(income, expense), count: entries.length };
}

export async function getMonthlyEvolution(
  filters: DashboardFilters,
  /** string = "project every month of the window" (dashboard); string[] = project only these (reports). */
  obligationsMonth?: string | string[]
): Promise<MonthlyEvolutionDTO[]> {
  const supabase = await createClient();
  const user = await getUser();

  const months: string[] = [];
  let cursor = filters.periodStart.slice(0, 7);
  const endMonth = filters.periodEnd.slice(0, 7);
  while (cursor <= endMonth) {
    months.push(cursor);
    cursor = monthKey(addMonthsToIsoDate(`${cursor}-01`, 1));
  }

  // Every bar projects its own month's unpaid obligations (despesas programadas + parcelamentos,
  // por competência), not just the viewed month — assim o cálculo é o mesmo em toda a janela e
  // uma barra futura não aparece "menor" só por ainda não ter os lançamentos fixos. Cada entrada
  // carrega `${mês}-01` como data, então cai na barra do seu mês. `obligationsMonth` funciona
  // aqui só como flag "projetar obrigações"; quando setado, projeta em todos os `months`.
  const entries = await fetchPeriodEntries(
    supabase,
    user.id,
    filters,
    Array.isArray(obligationsMonth) ? obligationsMonth : obligationsMonth ? months : undefined
  );

  // Reserved flow (Meta aporte/resgate) per month — a third bar, same unit as income/expense.
  // Net Σ RESERVE − Σ REDEEM dated in each month; goal-linked rows only (an orphaned RESERVE from
  // a deleted goal is excluded). Respects the account filter for consistency, ignores the
  // category filter (RESERVE/REDEEM carry no analytics category).
  let reservedQuery = supabase
    .from("transactions")
    .select("amount, type, date")
    .eq("user_id", user.id)
    .in("type", ["RESERVE", "REDEEM"])
    .not("goal_id", "is", null)
    .gte("date", filters.periodStart)
    .lte("date", filters.periodEnd);
  if (filters.accounts?.length) {
    const list = filters.accounts.join(",");
    reservedQuery = reservedQuery.or(`origin_account_id.in.(${list}),destination_account_id.in.(${list})`);
  }
  const { data: reservedRows, error: reservedError } = await reservedQuery;
  if (reservedError) throw new Error(reservedError.message);

  return months.map((month) => {
    const monthEntries = entries.filter((e) => monthKey(e.date) === month);
    const monthReserved = (reservedRows ?? []).filter((r) => monthKey(r.date) === month);
    return {
      month: formatMonthLabel(month, true),
      income: sumMoney(monthEntries.filter((e) => e.type === "INCOME").map((e) => e.amount)),
      expense: sumMoney(monthEntries.filter((e) => e.type === "EXPENSE").map((e) => e.amount)),
      reserved: subtractMoney(
        sumMoney(monthReserved.filter((r) => r.type === "RESERVE").map((r) => r.amount)),
        sumMoney(monthReserved.filter((r) => r.type === "REDEEM").map((r) => r.amount))
      ),
    };
  });
}

/** Defaults to EXPENSE when no transactionType filter is set — a spending breakdown is the common case for a donut chart. */
export async function getCategoryDistribution(
  filters: DashboardFilters,
  obligationsMonth?: string | string[]
): Promise<CategoryDistributionDTO[]> {
  const supabase = await createClient();
  const user = await getUser();
  const effectiveFilters: DashboardFilters = { ...filters, transactionType: filters.transactionType ?? "EXPENSE" };
  const entries = await fetchPeriodEntries(supabase, user.id, effectiveFilters, toMonthList(obligationsMonth));

  const byCategory = new Map<string, { categoryId: string; categoryName: string; color: string; icon: string | null; amounts: number[] }>();
  for (const entry of entries) {
    const key = entry.categoryId ?? "uncategorized";
    const bucket = byCategory.get(key) ?? { categoryId: key, categoryName: entry.categoryName, color: entry.categoryColor, icon: entry.categoryIcon, amounts: [] };
    bucket.amounts.push(entry.amount);
    byCategory.set(key, bucket);
  }

  const slices = [...byCategory.values()]
    .map((bucket) => ({ categoryId: bucket.categoryId, categoryName: bucket.categoryName, total: sumMoney(bucket.amounts), color: bucket.color, icon: bucket.icon }))
    // A category whose month nets to zero (e.g. only an "Isento este mês" row) is no slice at all.
    .filter((slice) => slice.total > 0)
    .sort((a, b) => b.total - a.total);
  return groupSmallSlices(slices);
}

const MAX_DONUT_SLICES = 10;

/**
 * Past 10 slices, the smallest ones become a single "Outras N categorias" slice, so the donut stays readable on
 * a phone and its legend always adds up to the total in the middle (before, the legend stopped at
 * 8 and the rest was simply missing from it). "Sem categoria" is never folded in: the category
 * filter can't combine it with real ids, so clicking "Outros" would come back empty.
 */
function groupSmallSlices(slices: CategoryDistributionDTO[]): CategoryDistributionDTO[] {
  if (slices.length <= MAX_DONUT_SLICES) return slices;
  const uncategorized = slices.find((s) => s.categoryId === "uncategorized");
  const named = slices.filter((s) => s !== uncategorized);
  const keep = MAX_DONUT_SLICES - 1 - (uncategorized ? 1 : 0);
  const rest = named.slice(keep);
  const kept = [...named.slice(0, keep), ...(uncategorized ? [uncategorized] : [])].sort((a, b) => b.total - a.total);
  return [
    ...kept,
    {
      categoryId: "others",
      // Not just "Outros": the default starter pack has a real "📦 Outros" category, and the two
      // side by side in the legend would read as the same thing.
      categoryName: `Outras ${rest.length} categorias`,
      total: sumMoney(rest.map((s) => s.total)),
      color: "var(--color-neutral-400)",
      icon: null,
      groupedCategoryIds: rest.map((s) => s.categoryId),
    },
  ];
}

export async function getTransactionsFiltered(
  filters: DashboardFilters,
  options: {
    /**
     * Which date a card-installment row shows (and sorts by). "purchase" (dashboard — one month,
     * so every installment row is a different purchase) = the real purchase date. "due" (reports —
     * many months, where the same purchase's installments would all repeat the purchase date and
     * look duplicated) = the installment's own invoice due date (competence month + card due_day).
     */
    installmentDate?: "purchase" | "due";
  } = {}
): Promise<TransactionViewDTO[]> {
  const supabase = await createClient();
  const user = await getUser();

  let txQuery = supabase
    .from("transactions")
    .select(
      "id, date, description, type, amount, category_id, subcategory_id, origin_account_id, destination_account_id, categories(name), subcategories(name), origin:accounts!transactions_origin_account_id_fkey(name, type), destination:accounts!transactions_destination_account_id_fkey(name, type)"
    )
    .eq("user_id", user.id)
    .in("type", ["INCOME", "EXPENSE"])
    .gte("date", filters.periodStart)
    .lte("date", filters.periodEnd)
    .order("date", { ascending: false });

  if (filters.transactionType) txQuery = txQuery.eq("type", filters.transactionType);
  if (filters.uncategorizedOnly) txQuery = txQuery.is("category_id", null);
  else if (filters.categories?.length) txQuery = txQuery.in("category_id", filters.categories);
  if (filters.subcategories?.length) txQuery = txQuery.in("subcategory_id", filters.subcategories);
  if (filters.descriptionSearch) txQuery = txQuery.ilike("description", ilikePattern(filters.descriptionSearch));
  if (filters.accounts?.length) {
    const list = filters.accounts.join(",");
    txQuery = txQuery.or(`origin_account_id.in.(${list}),destination_account_id.in.(${list})`);
  }

  const { data: transactionsData, error: txError } = await txQuery;
  if (txError) throw new Error(txError.message);
  const transactions = (transactionsData ?? []) as unknown as Array<{
    id: string;
    date: string;
    description: string | null;
    type: "INCOME" | "EXPENSE";
    amount: number;
    category_id: string | null;
    subcategory_id: string | null;
    origin_account_id: string | null;
    destination_account_id: string | null;
    categories: { name: string } | null;
    subcategories: { name: string } | null;
    origin: { name: string; type: AccountType } | null;
    destination: { name: string; type: AccountType } | null;
  }>;

  const results: TransactionViewDTO[] = transactions.map((row) => ({
    id: row.id,
    date: row.date,
    description: row.description ?? "",
    type: row.type,
    categoryId: row.category_id,
    category: row.categories?.name ?? "",
    subcategoryId: row.subcategory_id,
    subcategory: row.subcategories?.name ?? "",
    accountId: row.origin_account_id ?? row.destination_account_id,
    account: row.origin?.name ?? row.destination?.name ?? "",
    accountType: row.origin?.type ?? row.destination?.type ?? null,
    amount: row.amount,
    source: "transaction" as const,
    originAccountId: row.origin_account_id,
    destinationAccountId: row.destination_account_id,
  }));

  if (filters.transactionType === "INCOME") return results;
  results.push(...(await getCardInstallmentRows(filters, options)));
  return results.sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * The card side of a transaction list: one row per installment whose competence is in the period
 * (or, with `cardBasis: "purchase"`, one row per purchase made in it). Shared by the dashboard /
 * reports Explorer (via getTransactionsFiltered) and Movimentações, which lists every
 * `transactions` type plus these rows. Honors filters.accounts (card ids), categories,
 * subcategories, uncategorizedOnly, descriptionSearch. Newest first.
 */
export async function getCardInstallmentRows(
  filters: DashboardFilters,
  options: { installmentDate?: "purchase" | "due" } = {}
): Promise<TransactionViewDTO[]> {
  const supabase = await createClient();
  const user = await getUser();
  const results: TransactionViewDTO[] = [];

  let purchaseQuery = supabase
    .from("card_purchases")
    .select("id, amount, description, purchase_date, installments, category_id, subcategory_id, credit_card_id, categories(name), subcategories(name), accounts(name)")
    .eq("user_id", user.id);
  if (filters.uncategorizedOnly) purchaseQuery = purchaseQuery.is("category_id", null);
  else if (filters.categories?.length) purchaseQuery = purchaseQuery.in("category_id", filters.categories);
  if (filters.subcategories?.length) purchaseQuery = purchaseQuery.in("subcategory_id", filters.subcategories);
  if (filters.accounts?.length) purchaseQuery = purchaseQuery.in("credit_card_id", filters.accounts);
  if (filters.descriptionSearch) purchaseQuery = purchaseQuery.ilike("description", ilikePattern(filters.descriptionSearch));
  const purchaseBasis = filters.cardBasis === "purchase";
  if (purchaseBasis) purchaseQuery = purchaseQuery.gte("purchase_date", filters.periodStart).lte("purchase_date", filters.periodEnd);

  const { data: purchasesData, error: purchaseError } = await purchaseQuery;
  if (purchaseError) throw new Error(purchaseError.message);
  const purchases = (purchasesData ?? []) as unknown as Array<{
    id: string;
    amount: number;
    description: string | null;
    purchase_date: string;
    installments: number;
    category_id: string | null;
    subcategory_id: string | null;
    credit_card_id: string;
    categories: { name: string } | null;
    subcategories: { name: string } | null;
    accounts: { name: string } | null;
  }>;

  // Purchase basis (reports): one row per purchase at its full amount — the installments aren't
  // what's being looked at. `id` is the purchase's own id (no single installment stands for it).
  if (purchaseBasis) {
    for (const purchase of purchases) {
      results.push({
        id: purchase.id,
        date: purchase.purchase_date,
        description: purchase.description ?? "",
        type: "EXPENSE",
        categoryId: purchase.category_id,
        category: purchase.categories?.name ?? "",
        subcategoryId: purchase.subcategory_id,
        subcategory: purchase.subcategories?.name ?? "",
        accountId: purchase.credit_card_id,
        account: purchase.accounts?.name ?? "",
        accountType: "CREDIT_CARD" as const,
        amount: purchase.amount,
        source: "installment" as const,
        purchaseId: purchase.id,
      });
    }
    return results.sort((a, b) => b.date.localeCompare(a.date));
  }

  const purchaseIds = purchases.map((p) => p.id);
  if (!purchaseIds.length) return results;

  const { data: installments, error: installmentError } = await supabase
    .from("card_installments")
    .select("id, amount, competence, purchase_id, paid_before_system")
    .in("purchase_id", purchaseIds)
    .gte("competence", filters.periodStart)
    .lte("competence", filters.periodEnd);
  if (installmentError) throw new Error(installmentError.message);

  const purchaseById = new Map(purchases.map((p) => [p.id, p]));
  const periodInstallments = installments ?? [];

  // "N/total": numbered over ALL the purchase's installments ordered by competence (never just
  // the ones inside the period — see AI_CONTEXT "installment_number is not a stored column").
  const multiPurchaseIds = [
    ...new Set(periodInstallments.map((i) => i.purchase_id).filter((id) => (purchaseById.get(id)?.installments ?? 1) > 1)),
  ];
  const installmentNumber = new Map<string, number>();
  if (multiPurchaseIds.length) {
    const { data: allInstallments, error: allError } = await supabase
      .from("card_installments")
      .select("id, purchase_id, competence")
      .in("purchase_id", multiPurchaseIds)
      .order("competence", { ascending: true })
      .order("id", { ascending: true });
    if (allError) throw new Error(allError.message);
    const counter = new Map<string, number>();
    for (const inst of allInstallments ?? []) {
      const n = (counter.get(inst.purchase_id) ?? 0) + 1;
      counter.set(inst.purchase_id, n);
      installmentNumber.set(inst.id, n);
    }
  }

  const dueDayByCard = new Map<string, number>();
  if (options.installmentDate === "due") {
    const cardIds = [...new Set(periodInstallments.map((i) => purchaseById.get(i.purchase_id)?.credit_card_id).filter(Boolean))] as string[];
    if (cardIds.length) {
      const { data: cards, error: cardsError } = await supabase.from("credit_cards").select("account_id, due_day").in("account_id", cardIds);
      if (cardsError) throw new Error(cardsError.message);
      for (const c of cards ?? []) dueDayByCard.set(c.account_id as string, c.due_day as number);
    }
  }

  for (const row of periodInstallments) {
    const purchase = purchaseById.get(row.purchase_id);
    if (!purchase) continue;
    const dueDay = dueDayByCard.get(purchase.credit_card_id);
    const total = purchase.installments ?? 1;
    results.push({
      id: row.id,
      // Selected by competence (it belongs to that month's invoice). Dashboard: the row shows —
      // and sorts by — the real purchase date. Reports: the installment's invoice due date.
      date: dueDay ? `${row.competence.slice(0, 7)}-${String(dueDay).padStart(2, "0")}` : purchase.purchase_date,
      installmentNumber: total > 1 ? installmentNumber.get(row.id) : undefined,
      totalInstallments: total > 1 ? total : undefined,
      description: purchase.description ?? "",
      type: "EXPENSE",
      categoryId: purchase.category_id,
      category: purchase.categories?.name ?? "",
      subcategoryId: purchase.subcategory_id,
      subcategory: purchase.subcategories?.name ?? "",
      accountId: purchase.credit_card_id,
      account: purchase.accounts?.name ?? "",
      accountType: "CREDIT_CARD" as const,
      amount: row.amount,
      source: "installment" as const,
      purchaseId: purchase.id,
      paidBeforeSystem: row.paid_before_system,
    });
  }

  return results.sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * "Despesas de {mês}" dashboard card — a calendar month's spending, split into what's already
 * settled (`paidTotal`) and what still has to be paid (`items`, one per open commitment).
 * Follows the dashboard's viewed month (`month`, defaulting to today's real month when omitted)
 * so it moves along with the rest of the page's period filter instead of staying pinned to today.
 * INSTALLMENT_PLAN debts are judged by competence (`startCompetence`/`paidThroughCompetence` from
 * `getDebts()`, both month-independent), so they're correct for any browsed month. OVERDUE_BILL,
 * which has no competence concept, still just shows as always-outstanding regardless of month.
 *
 * `total` = `paidTotal + remainingTotal` = "despesas realizadas do mês + o que ainda falta
 * pagar". Since 2026-08-28 the DESPESAS summary card folds in the same unpaid despesas
 * programadas / dívidas programadas projection (via `fetchUnpaidObligationEntries`), so `total`
 * now reconciles exactly with DESPESAS — both are real EXPENSE by competence plus the identical
 * set of unpaid projections.
 *
 * Card spend is counted BY COMPETENCE, same as every other analytic (getCardSummary's
 * `currentMonthInvoice`/`currentMonthPaidAmount`), NOT by outstanding balance — an earlier
 * version used `getCardBalanceThroughMonth` and undercounted the month whenever a card's
 * installments hadn't been billed/paid yet. Each card's still-unpaid slice of this month's
 * invoice (`currentMonthInvoice - currentMonthPaidAmount`) is one "Fatura {cartão}" item; the
 * paid slice goes into `paidTotal`.
 *
 * `paidTotal` = every EXPENSE transaction dated this month (regular spend, plus bank/cash-paid
 * despesas programadas and debt payments via linked transaction) + Σ `currentMonthPaidAmount`
 * (the paid portion of each card's current-month invoice). CREDIT_CARD_PAYMENT transactions are
 * deliberately NOT summed here — that would double-count against the by-competence card figure
 * (a payment made this month usually settles a *prior* month's invoice anyway).
 *
 * Self-contained (does its own fetches) so all aggregation stays in the service — the redundancy
 * with the page's own getFixedExpenses/getDebts/getAccounts calls is small (month-scoped, and
 * getOptionalUser is request-cached).
 */
export async function getCurrentMonthObligations(
  month: string = monthKey(todayIso())
): Promise<MonthObligationsDTO> {
  const supabase = await createClient();
  const user = await getUser();
  const monthStart = startOfMonth(`${month}-01`);
  const monthEnd = endOfMonth(`${month}-01`);

  const accounts = await getAccounts();
  const cards = accounts.filter((a) => a.type === "CREDIT_CARD");

  const [cardSummaries, fixedExpenses, debts, paidResult] = await Promise.all([
    Promise.all(cards.map(async (card) => ({ card, summary: await getCardSummary(card.id, month, card.creditLimit ?? null) }))),
    getFixedExpenses(`${month}-01`),
    getDebts(),
    supabase
      .from("transactions")
      .select("amount")
      .eq("user_id", user.id)
      .eq("type", "EXPENSE")
      .gte("date", monthStart)
      .lte("date", monthEnd),
  ]);
  if (paidResult.error) throw new Error(paidResult.error.message);

  const items: MonthObligationItemDTO[] = [];

  for (const { card, summary } of cardSummaries) {
    const unpaid = subtractMoney(summary.currentMonthInvoice, summary.currentMonthPaidAmount);
    if (unpaid > 0) {
      items.push({ id: card.id, kind: "CARD", description: `Fatura ${card.name}`, amount: unpaid, dueDay: card.dueDay });
    }
  }
  for (const fe of fixedExpenses) {
    if (!fe.isPaidThisMonth) {
      items.push({ id: fe.id, kind: "FIXED_EXPENSE", description: fe.name, amount: fe.plannedAmount, dueDay: fe.dueDay });
    }
  }
  for (const debt of debts) {
    if (debt.side !== "PAYABLE" || debt.kind === "PERSONAL") continue;
    if (debt.kind === "INSTALLMENT_PLAN") {
      // Competence-anchored (see fetchUnpaidObligationEntries above): shown for `month` only once
      // the plan has started and that competence isn't covered by payments (oldest-first).
      const started = !debt.startCompetence || month >= debt.startCompetence;
      const covered = debt.paidThroughCompetence !== undefined && month <= debt.paidThroughCompetence;
      if (started && !covered) {
        // How far behind (auditoria U19): competences before `month` still open — from the first
        // uncovered one up to month−1. Informational only: the item (and the donut) still counts
        // just this month's installment.
        const firstOpen = debt.paidThroughCompetence
          ? monthKey(addMonthsToIsoDate(`${debt.paidThroughCompetence}-01`, 1))
          : debt.startCompetence;
        const overdueInstallments = firstOpen ? Math.max(0, monthsBetween(firstOpen, month)) : 0;
        const openAmount = debt.monthlyAmount
          ? Math.min(debt.remainingBalance, multiplyMoney(debt.monthlyAmount, overdueInstallments + 1))
          : debt.remainingBalance;
        items.push({
          id: debt.id,
          kind: "DEBT",
          description: debt.agent,
          amount: debt.monthlyAmount ?? debt.remainingBalance,
          dueDay: debt.dueDay,
          ...(overdueInstallments > 0 ? { overdueInstallments, openAmount } : {}),
        });
      }
    } else {
      // OVERDUE_BILL — always outstanding, no paidThisMonth / dueDay concept
      items.push({ id: debt.id, kind: "DEBT", description: debt.agent, amount: debt.remainingBalance });
    }
  }

  items.sort((a, b) => b.amount - a.amount);

  const paidTotal = sumMoney([
    ...(paidResult.data ?? []).map((r) => r.amount),
    ...cardSummaries.map(({ summary }) => summary.currentMonthPaidAmount),
  ]);
  const remainingTotal = sumMoney(items.map((i) => i.amount));
  const total = addMoney(paidTotal, remainingTotal);

  return { month, items, paidTotal, remainingTotal, total };
}

/**
 * Default month the Dashboard lands on when the user hasn't picked one (no `?month=` in the URL,
 * and the default "month" preset). Mirrors `getDefaultCardsMonth`'s practicality tweak: if every
 * expense of the current real month is already paid (`getCurrentMonthObligations(currentMonth)`
 * has nothing left in `remainingTotal`), jump straight to next month — but only when next month
 * actually has expenses to look at; with next month empty, stay on the current month.
 *
 * Reuses `getCurrentMonthObligations` so "todas as despesas já foram pagas" means exactly what
 * the "Despesas de {mês}" card shows. When the current month still has something unpaid (the
 * common case) this is a single extra call.
 */
export async function getDefaultDashboardMonth(): Promise<string> {
  const currentMonth = monthKey(todayIso());
  const current = await getCurrentMonthObligations(currentMonth);
  if (current.remainingTotal > 0) return currentMonth;

  const nextMonth = monthKey(addMonthsToIsoDate(`${currentMonth}-01`, 1));
  const next = await getCurrentMonthObligations(nextMonth);
  return next.total > 0 ? nextMonth : currentMonth;
}
