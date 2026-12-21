import { createClient } from "@/lib/supabase/server";
import { sumMoney } from "@/lib/utils/money";
import { formatCurrency } from "@/lib/utils/currency";
import { startOfMonth, todayIso, addMonthsToIsoDate } from "@/lib/utils/date";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/**
 * Real spend for a category/subcategory in a month: transactions (by date) +
 * card_installments (by competence, never purchase_date — see AI_CONTEXT.md).
 */
export async function getActualAmountForCategory(
  supabase: Supabase,
  userId: string,
  categoryId: string,
  subcategoryId: string | null | undefined,
  monthStart: string,
  monthEnd: string
): Promise<number> {
  let txQuery = supabase
    .from("transactions")
    .select("amount")
    .eq("user_id", userId)
    .eq("category_id", categoryId)
    .gte("date", monthStart)
    .lte("date", monthEnd);
  if (subcategoryId) txQuery = txQuery.eq("subcategory_id", subcategoryId);

  const { data: transactions, error: txError } = await txQuery;
  if (txError) throw new Error(txError.message);

  let purchaseQuery = supabase.from("card_purchases").select("id").eq("user_id", userId).eq("category_id", categoryId);
  if (subcategoryId) purchaseQuery = purchaseQuery.eq("subcategory_id", subcategoryId);
  const { data: purchases, error: purchaseError } = await purchaseQuery;
  if (purchaseError) throw new Error(purchaseError.message);

  const purchaseIds = (purchases ?? []).map((p) => p.id);
  let installmentsTotal = 0;
  if (purchaseIds.length) {
    const { data: installments, error: installmentError } = await supabase
      .from("card_installments")
      .select("amount")
      .in("purchase_id", purchaseIds)
      .gte("competence", monthStart)
      .lte("competence", monthEnd);
    if (installmentError) throw new Error(installmentError.message);
    installmentsTotal = sumMoney((installments ?? []).map((i) => i.amount));
  }

  return sumMoney([sumMoney((transactions ?? []).map((t) => t.amount)), installmentsTotal]);
}

/**
 * Budgets are competence windows (migration 0045): a row is in effect in month M when
 * start_competence <= M <= end_competence (NULL = open-ended). This is the `.or()` half of that
 * filter — always paired with `.lte("start_competence", M)`.
 */
export function inEffectFilter(monthStart: string): string {
  return `end_competence.is.null,end_competence.gte.${monthStart}`;
}

export type BudgetWindowRow = {
  id: string;
  category_id: string;
  subcategory_id: string | null;
  amount: number;
  start_competence: string;
  end_competence: string | null;
};
const BUDGET_WINDOW_COLUMNS = "id, category_id, subcategory_id, amount, start_competence, end_competence";

/** A month before the current real month is history: budgets there are never written (user's rule, 2026-12-20). */
export function assertEditableBudgetMonth(month: string): void {
  if (startOfMonth(month) < startOfMonth(todayIso())) {
    throw new Error("Meses anteriores não podem ser alterados — o orçamento de um mês passado fica como histórico.");
  }
}

/** The active row of this (category, subcategory) in effect in `month`, if any. */
export async function findBudgetInEffect(
  supabase: Supabase,
  userId: string,
  categoryId: string,
  subcategoryId: string | null | undefined,
  month: string
): Promise<BudgetWindowRow | null> {
  const monthStart = startOfMonth(month);
  let query = supabase
    .from("budgets")
    .select(BUDGET_WINDOW_COLUMNS)
    .eq("user_id", userId)
    .eq("category_id", categoryId)
    .eq("active", true)
    .lte("start_competence", monthStart)
    .or(inEffectFilter(monthStart));
  query = subcategoryId ? query.eq("subcategory_id", subcategoryId) : query.is("subcategory_id", null);
  const { data, error } = await query.maybeSingle();
  if (error) throw new Error(error.message);
  return (data as BudgetWindowRow | null) ?? null;
}

/** Last month a new row starting in `month` may cover: the month before the next row of the same line, or open-ended. */
export async function budgetWindowEndFrom(
  supabase: Supabase,
  userId: string,
  categoryId: string,
  subcategoryId: string | null | undefined,
  month: string
): Promise<string | null> {
  let query = supabase
    .from("budgets")
    .select("start_competence")
    .eq("user_id", userId)
    .eq("category_id", categoryId)
    .eq("active", true)
    .gt("start_competence", startOfMonth(month))
    .order("start_competence", { ascending: true })
    .limit(1);
  query = subcategoryId ? query.eq("subcategory_id", subcategoryId) : query.is("subcategory_id", null);
  const { data, error } = await query.maybeSingle();
  if (error) throw new Error(error.message);
  return data ? addMonthsToIsoDate(data.start_competence, -1) : null;
}

/** New row from `month` on (up to the next row of the same line, if one is already planned). */
export async function insertBudgetFrom(
  supabase: Supabase,
  userId: string,
  categoryId: string,
  subcategoryId: string | null | undefined,
  month: string,
  amount: number
): Promise<string> {
  const monthStart = startOfMonth(month);
  const end = await budgetWindowEndFrom(supabase, userId, categoryId, subcategoryId, monthStart);
  const { data, error } = await supabase
    .from("budgets")
    .insert({ user_id: userId, category_id: categoryId, subcategory_id: subcategoryId ?? null, start_competence: monthStart, end_competence: end, amount })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return data.id;
}

/**
 * New amount from `month` on, never touching the months before it: a row that started in
 * `month` is updated in place; an older one is closed at `month − 1` and a new row carries the
 * new amount from `month` to the old row's end.
 */
export async function setBudgetAmountFrom(supabase: Supabase, userId: string, row: BudgetWindowRow, month: string, amount: number): Promise<void> {
  const monthStart = startOfMonth(month);
  if (row.start_competence >= monthStart) {
    const { error } = await supabase.from("budgets").update({ amount }).eq("id", row.id);
    if (error) throw new Error(error.message);
    return;
  }
  const { error: closeError } = await supabase.from("budgets").update({ end_competence: addMonthsToIsoDate(monthStart, -1) }).eq("id", row.id);
  if (closeError) throw new Error(closeError.message);
  const { error: insertError } = await supabase.from("budgets").insert({
    user_id: userId,
    category_id: row.category_id,
    subcategory_id: row.subcategory_id,
    start_competence: monthStart,
    end_competence: row.end_competence,
    amount,
  });
  if (insertError) throw new Error(insertError.message);
}

/** Stops a row from `month` on: closed at `month − 1`, or deactivated when it starts in `month` (or later). */
export async function endBudgetFrom(supabase: Supabase, row: BudgetWindowRow, month: string): Promise<void> {
  const monthStart = startOfMonth(month);
  const { error } =
    row.start_competence >= monthStart
      ? await supabase.from("budgets").update({ active: false }).eq("id", row.id)
      : await supabase.from("budgets").update({ end_competence: addMonthsToIsoDate(monthStart, -1) }).eq("id", row.id);
  if (error) throw new Error(error.message);
}

/**
 * Budget hierarchy floor — see AI_CONTEXT.md "Budget hierarchy". A category's budget must always
 * be >= the sum of its subcategory budgets in effect in `month` plus its own directly-attached (no
 * subcategory) fixed expenses in effect in `month`.
 */
export async function getCategoryBudgetFloor(
  supabase: Supabase,
  userId: string,
  categoryId: string,
  month: string
): Promise<number> {
  const monthStart = startOfMonth(month);
  const [{ data: subBudgets, error: subError }, { data: fixedExpenses, error: feError }] = await Promise.all([
    supabase
      .from("budgets")
      .select("amount")
      .eq("user_id", userId)
      .eq("category_id", categoryId)
      .eq("active", true)
      .not("subcategory_id", "is", null)
      .lte("start_competence", monthStart)
      .or(inEffectFilter(monthStart)),
    supabase
      .from("fixed_expenses")
      .select("amount")
      .eq("user_id", userId)
      .eq("category_id", categoryId)
      .is("subcategory_id", null)
      .lte("start_competence", monthStart)
      .or(inEffectFilter(monthStart)),
  ]);
  if (subError) throw new Error(subError.message);
  if (feError) throw new Error(feError.message);
  return sumMoney([...(subBudgets ?? []).map((b) => b.amount), ...(fixedExpenses ?? []).map((f) => f.amount)]);
}

/**
 * A subcategory's budget must always be >= the sum of fixed expenses attached to it that are
 * actually active (start/end competence window) in `month` — a fixed expense that hasn't started
 * yet or has already ended doesn't count toward the floor of a month outside its window (see
 * AI_CONTEXT.md "Despesas Programadas — janela de competência").
 */
export async function getSubcategoryBudgetFloor(
  supabase: Supabase,
  userId: string,
  subcategoryId: string,
  month: string
): Promise<number> {
  const monthStart = startOfMonth(month);
  const { data, error } = await supabase
    .from("fixed_expenses")
    .select("amount")
    .eq("user_id", userId)
    .eq("subcategory_id", subcategoryId)
    .lte("start_competence", monthStart)
    .or(inEffectFilter(monthStart));
  if (error) throw new Error(error.message);
  return sumMoney((data ?? []).map((f) => f.amount));
}

/**
 * A budget row covers every month from `from` to `to` (NULL = open-ended), so its amount must
 * clear the floor of each of them, not just the first. The floor only changes when a fixed
 * expense or (for a category) a subcategory budget starts, so it's evaluated at `from` and at
 * each of those starts inside the window — the max is the real minimum.
 */
export async function getBudgetFloorOverWindow(
  supabase: Supabase,
  userId: string,
  categoryId: string,
  subcategoryId: string | null | undefined,
  from: string,
  to: string | null
): Promise<number> {
  const fromStart = startOfMonth(from);
  let feStarts = supabase.from("fixed_expenses").select("start_competence").eq("user_id", userId).gt("start_competence", fromStart);
  feStarts = subcategoryId ? feStarts.eq("subcategory_id", subcategoryId) : feStarts.eq("category_id", categoryId).is("subcategory_id", null);
  if (to) feStarts = feStarts.lte("start_competence", to);
  const { data: feRows, error: feError } = await feStarts;
  if (feError) throw new Error(feError.message);
  const starts = new Set<string>([fromStart, ...(feRows ?? []).map((r) => r.start_competence)]);

  if (!subcategoryId) {
    let subStarts = supabase
      .from("budgets")
      .select("start_competence")
      .eq("user_id", userId)
      .eq("category_id", categoryId)
      .eq("active", true)
      .not("subcategory_id", "is", null)
      .gt("start_competence", fromStart);
    if (to) subStarts = subStarts.lte("start_competence", to);
    const { data: subRows, error: subError } = await subStarts;
    if (subError) throw new Error(subError.message);
    for (const r of subRows ?? []) starts.add(r.start_competence);
  }

  const floors = await Promise.all(
    [...starts].map((m) =>
      subcategoryId ? getSubcategoryBudgetFloor(supabase, userId, subcategoryId, m) : getCategoryBudgetFloor(supabase, userId, categoryId, m)
    )
  );
  return Math.max(0, ...floors);
}

async function raiseOrCreateBudgetToFloor(
  supabase: Supabase,
  userId: string,
  categoryId: string,
  subcategoryId: string | null,
  month: string,
  label: string,
  floor: number
): Promise<string | null> {
  if (floor <= 0) return null;
  const existing = await findBudgetInEffect(supabase, userId, categoryId, subcategoryId, month);

  if (!existing) {
    await insertBudgetFrom(supabase, userId, categoryId, subcategoryId, month, floor);
    return `Orçamento de ${label} criado em ${formatCurrency(floor)} para acomodar a(s) despesa(s) fixa(s) registrada(s).`;
  }
  if (existing.amount < floor) {
    await setBudgetAmountFrom(supabase, userId, existing, month, floor);
    return `Orçamento de ${label} foi aumentado de ${formatCurrency(existing.amount)} para ${formatCurrency(floor)} para acomodar o que já está comprometido.`;
  }
  return null;
}
/**
 * Called after any fixed-expense create/update, for one specific `month`, and returns
 * human-readable notices for the UI to surface. Never blocks. `subcategoryId` is the level a
 * fixed expense actually lands on:
 *
 * - When set, only the SUBCATEGORY's own floor is raised/created — a subcategory-level fixed
 *   expense never raises or creates the category's row (decided 2026-08-10, at the user's
 *   request — see AI_CONTEXT.md "Budget hierarchy" for the 4 worked cases). The category is only
 *   ever *deactivated* afterward, via `deactivateCategoryBudgetIfOverCommitted`, if the raised
 *   subcategory sum has caught up to (or passed) an already-existing category row; a category
 *   with no row of its own stays that way.
 * - When `null` (a fixed expense attached directly to the category, no subcategory), the
 *   category's own floor is raised/created as before — there's no subcategory level to defer to.
 */
export async function reconcileBudgetFloors(
  supabase: Supabase,
  userId: string,
  categoryId: string | null | undefined,
  subcategoryId: string | null | undefined,
  month: string
): Promise<string[]> {
  if (!categoryId) return [];
  const notices: string[] = [];

  if (subcategoryId) {
    const { data: subcategory } = await supabase.from("subcategories").select("name").eq("id", subcategoryId).single();
    const subFloor = await getSubcategoryBudgetFloor(supabase, userId, subcategoryId, month);
    const subNotice = await raiseOrCreateBudgetToFloor(supabase, userId, categoryId, subcategoryId, month, subcategory?.name ?? "subcategoria", subFloor);
    if (subNotice) notices.push(subNotice);

    const deactivateNotice = await deactivateCategoryBudgetIfOverCommitted(supabase, userId, categoryId, month);
    if (deactivateNotice) notices.push(deactivateNotice);
    return notices;
  }

  const { data: category } = await supabase.from("categories").select("name").eq("id", categoryId).single();
  const categoryName = category?.name ?? "categoria";
  const catFloor = await getCategoryBudgetFloor(supabase, userId, categoryId, month);
  const catNotice = await raiseOrCreateBudgetToFloor(supabase, userId, categoryId, null, month, categoryName, catFloor);
  if (catNotice) notices.push(catNotice);

  return notices;
}

/**
 * Fixed-expense-driven floor propagation, scoped to the two months a user can actually be
 * planning at once (decided 2026-08-08, AI_CONTEXT.md "Budgets"): always reconciles the current
 * real month, and — only if a budget already exists for next month **at the same level** this
 * fixed expense targets (the subcategory's row when `subcategoryId` is set, the category's row
 * otherwise) — reconciles next month too, so a fixed expense registered today doesn't silently
 * skip a plan the user already made ahead of time. Checking the matching level (fixed
 * 2026-08-10) matters now that a subcategory-level fixed expense never touches the category: a
 * user who only pre-planned next month's subcategory budget (no category row) must still get
 * that subcategory raised, not be skipped because no category row existed to gate on.
 */
export async function reconcileFixedExpenseFloors(
  supabase: Supabase,
  userId: string,
  categoryId: string | null | undefined,
  subcategoryId: string | null | undefined
): Promise<string[]> {
  if (!categoryId) return [];
  const currentMonth = startOfMonth(todayIso());
  const nextMonth = addMonthsToIsoDate(currentMonth, 1);

  const notices = await reconcileBudgetFloors(supabase, userId, categoryId, subcategoryId, currentMonth);

  const nextMonthBudget = await findBudgetInEffect(supabase, userId, categoryId, subcategoryId, nextMonth);

  if (nextMonthBudget) {
    notices.push(...(await reconcileBudgetFloors(supabase, userId, categoryId, subcategoryId, nextMonth)));
  }

  return notices;
}

/**
 * The actual fix for the "budget gets set to the sum of its subcategories" bug (AI_CONTEXT.md
 * "Budgets"): saving a subcategory budget (or raising one via a subcategory-level fixed expense)
 * never raises or creates the parent category's row — it can only invalidate an existing one. If
 * the category has an active explicit row for `month` and the subcategory budgets under it now
 * sum to **at least** that row's amount — including an exact fill with zero headroom left, not
 * only strictly exceeding it (tightened 2026-08-10 at the user's request: a category number is
 * only meaningful while it still represents real unallocated headroom over its subcategories) —
 * the category row is ended from `month` on (never a "clamp"/silent value change; earlier months
 * keep it) and a notice is returned.
 * A category with direct fixed expenses (no subcategory) is never touched here — the
 * fixed-expense auto-create guarantees its row exists for a real floor, and that floor must never
 * be silently orphaned.
 */
export async function deactivateCategoryBudgetIfOverCommitted(
  supabase: Supabase,
  userId: string,
  categoryId: string,
  month: string
): Promise<string | null> {
  const monthStart = startOfMonth(month);

  const categoryBudget = await findBudgetInEffect(supabase, userId, categoryId, null, monthStart);
  if (!categoryBudget) return null;

  const [{ data: subBudgets, error: subError }, { data: directFixedExpenses, error: feError }] = await Promise.all([
    supabase
      .from("budgets")
      .select("amount")
      .eq("user_id", userId)
      .eq("category_id", categoryId)
      .eq("active", true)
      .not("subcategory_id", "is", null)
      .lte("start_competence", monthStart)
      .or(inEffectFilter(monthStart)),
    supabase
      .from("fixed_expenses")
      .select("id")
      .eq("user_id", userId)
      .eq("category_id", categoryId)
      .is("subcategory_id", null)
      .lte("start_competence", monthStart)
      .or(`end_competence.is.null,end_competence.gte.${monthStart}`),
  ]);
  if (subError) throw new Error(subError.message);
  if (feError) throw new Error(feError.message);

  if ((directFixedExpenses ?? []).length > 0) return null; // never orphan a direct fixed-expense floor

  const subcategorySum = sumMoney((subBudgets ?? []).map((b) => b.amount));
  if (categoryBudget.amount > subcategorySum) return null;

  const { data: category } = await supabase.from("categories").select("name").eq("id", categoryId).single();
  // From `month` on only — the category's number in earlier months stays as it was.
  await endBudgetFrom(supabase, categoryBudget, monthStart);

  return `O orçamento de ${category?.name ?? "categoria"} foi removido porque as subcategorias já ocupam todo o valor cadastrado (${formatCurrency(subcategorySum)}), sem espaço livre.`;
}
