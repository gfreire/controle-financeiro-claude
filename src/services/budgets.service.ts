import { createClient } from "@/lib/supabase/server";
import { getUser } from "@/lib/auth/getUser";
import { startOfMonth, endOfMonth, todayIso, monthKey } from "@/lib/utils/date";
import { formatCurrency } from "@/lib/utils/currency";
import {
  getActualAmountForCategory,
  getBudgetFloorOverWindow,
  deactivateCategoryBudgetIfOverCommitted,
  inEffectFilter,
  assertEditableBudgetMonth,
  findBudgetInEffect,
  budgetWindowEndFrom,
  insertBudgetFrom,
  setBudgetAmountFrom,
  endBudgetFrom,
  type BudgetWindowRow,
} from "./_shared";
import type { BudgetInput } from "@/lib/validations/budgets";
import type { BudgetDTO, BudgetTreeCategoryDTO, BudgetTreeSubcategoryDTO, BudgetMonthWindowDTO, FixedExpenseDTO } from "@/types/dto";

/** month: any ISO date within the target month. Returns the rows in effect in it (start <= month <= end). */
export async function getBudgets(month: string): Promise<BudgetDTO[]> {
  const supabase = await createClient();
  const user = await getUser();
  const monthStart = startOfMonth(month);
  const monthEnd = endOfMonth(month);

  const { data: budgets, error } = await supabase
    .from("budgets")
    .select("*, categories(name), subcategories(name)")
    .eq("user_id", user.id)
    .eq("active", true)
    .lte("start_competence", monthStart)
    .or(inEffectFilter(monthStart));
  if (error) throw new Error(error.message);

  const results = await Promise.all(
    (budgets ?? [])
      .filter((row) => row.category_id)
      .map(async (row) => {
        const actualAmount = await getActualAmountForCategory(supabase, user.id, row.category_id!, row.subcategory_id, monthStart, monthEnd);
        return {
          id: row.id,
          categoryId: row.category_id!,
          categoryName: row.categories?.name ?? "",
          subcategoryId: row.subcategory_id ?? undefined,
          subcategoryName: row.subcategories?.name ?? undefined,
          plannedAmount: row.amount,
          actualAmount,
          status: actualAmount > row.amount ? "EXCEEDED" : "OK",
          startCompetence: monthKey(row.start_competence),
          endCompetence: row.end_competence ? monthKey(row.end_competence) : undefined,
        } satisfies BudgetDTO;
      })
  );
  return results;
}

/**
 * Tree-shaped, grouped read used by the /budgets page and the dashboard panel (AI_CONTEXT.md
 * "Budgets"). A category's `budget` is its own real row for `month`, or `null` — never a computed
 * stand-in (see the "Budgets" doc section for why an implicit sum would create false alerts).
 * `fixedExpenses` is passed in rather than re-fetched — the caller already has it from
 * `getFixedExpenses(month)`, and this function only needs it for grouping/nesting.
 */
export async function getBudgetTree(month: string, fixedExpenses: FixedExpenseDTO[]): Promise<BudgetTreeCategoryDTO[]> {
  const supabase = await createClient();
  const user = await getUser();
  const monthStart = startOfMonth(month);
  const monthEnd = endOfMonth(month);

  const { data: rowsData, error } = await supabase
    .from("budgets")
    .select("id, category_id, subcategory_id, amount, start_competence, categories(name, icon), subcategories(name)")
    .eq("user_id", user.id)
    .eq("active", true)
    .lte("start_competence", monthStart)
    .or(inEffectFilter(monthStart));
  if (error) throw new Error(error.message);
  const rows = (rowsData ?? []) as unknown as Array<{
    id: string;
    category_id: string | null;
    subcategory_id: string | null;
    amount: number;
    start_competence: string;
    categories: { name: string; icon: string | null } | null;
    subcategories: { name: string } | null;
  }>;

  // Defensive, mirrors getBudgets above — category_id is nullable at the DB level even though
  // the app never creates a row without one; `.eq()` with a JS `null` would otherwise serialize
  // to the literal string "null" and fail as an invalid uuid.
  const validRows = rows.filter((r) => r.category_id);
  const categoryRows = validRows.filter((r) => !r.subcategory_id);
  const subcategoryRows = validRows.filter((r) => r.subcategory_id);
  // A category that only has fixed expenses this month (no budget row in effect) still shows up,
  // so they never vanish from /budgets (mobile audit B6).
  const categoryIds = new Set<string>([
    ...categoryRows.map((r) => r.category_id as string),
    ...subcategoryRows.map((r) => r.category_id as string),
    ...fixedExpenses.map((f) => f.categoryId),
  ]);
  const { data: categoryInfoData, error: categoryInfoError } = await supabase
    .from("categories")
    .select("id, name, icon")
    .in("id", [...categoryIds]);
  if (categoryInfoError) throw new Error(categoryInfoError.message);
  const categoryInfo = new Map((categoryInfoData ?? []).map((c) => [c.id, c]));

  const tree = await Promise.all(
    [...categoryIds].map(async (categoryId) => {
      const categoryRow = categoryRows.find((r) => r.category_id === categoryId);
      const subRowsHere = subcategoryRows.filter((r) => r.category_id === categoryId);
      const categoryFixedExpenses = fixedExpenses.filter((f) => f.categoryId === categoryId);
      const budgetedSubcategoryIds = new Set(subRowsHere.map((r) => r.subcategory_id));
      const directFixedExpenses = categoryRow ? categoryFixedExpenses.filter((f) => !f.subcategoryId) : [];
      const unbudgetedFixedExpenses = categoryFixedExpenses.filter((f) =>
        f.subcategoryId ? !budgetedSubcategoryIds.has(f.subcategoryId) : !categoryRow
      );

      const categoryName = categoryInfo.get(categoryId)?.name ?? categoryRow?.categories?.name ?? subRowsHere[0]?.categories?.name ?? "";
      const icon = categoryInfo.get(categoryId)?.icon ?? categoryRow?.categories?.icon ?? subRowsHere[0]?.categories?.icon ?? null;

      const [categoryActual, subcategories] = await Promise.all([
        categoryRow
          ? getActualAmountForCategory(supabase, user.id, categoryId, undefined, monthStart, monthEnd)
          : Promise.resolve(null),
        Promise.all(
          subRowsHere.map(async (sr) => {
            const actualAmount = await getActualAmountForCategory(supabase, user.id, categoryId, sr.subcategory_id, monthStart, monthEnd);
            return {
              budgetId: sr.id,
              subcategoryId: sr.subcategory_id as string,
              subcategoryName: sr.subcategories?.name ?? "",
              plannedAmount: sr.amount,
              actualAmount,
              status: actualAmount > sr.amount ? "EXCEEDED" : "OK",
              startCompetence: monthKey(sr.start_competence),
              fixedExpenses: fixedExpenses.filter((f) => f.subcategoryId === sr.subcategory_id),
            } satisfies BudgetTreeSubcategoryDTO;
          })
        ),
      ]);

      const budget: BudgetTreeCategoryDTO["budget"] =
        categoryRow && categoryActual !== null
          ? {
              id: categoryRow.id,
              plannedAmount: categoryRow.amount,
              actualAmount: categoryActual,
              status: categoryActual > categoryRow.amount ? "EXCEEDED" : "OK",
              startCompetence: monthKey(categoryRow.start_competence),
            }
          : null;

      return { categoryId, categoryName, icon, budget, subcategories, directFixedExpenses, unbudgetedFixedExpenses } satisfies BudgetTreeCategoryDTO;
    })
  );

  // Budgeted categories first, then the ones that only have fixed expenses.
  return tree.sort((a, b) => Number(!a.budget && !a.subcategories.length) - Number(!b.budget && !b.subcategories.length));
}

/**
 * Months before the current real one are history (read-only); the current month and any later
 * one can be planned (AI_CONTEXT.md "Budgets"). `hasCurrentMonthBudget` = some row is in effect
 * in the current month.
 */
export async function getBudgetMonthWindow(): Promise<BudgetMonthWindowDTO> {
  const supabase = await createClient();
  const user = await getUser();
  const currentMonth = startOfMonth(todayIso());

  const { data: currentRow, error } = await supabase
    .from("budgets")
    .select("id")
    .eq("user_id", user.id)
    .eq("active", true)
    .lte("start_competence", currentMonth)
    .or(inEffectFilter(currentMonth))
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);

  return { currentMonth, hasCurrentMonthBudget: !!currentRow };
}

async function getOwnBudgetRow(id: string): Promise<BudgetWindowRow & { active: boolean }> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("budgets")
    .select("id, category_id, subcategory_id, amount, start_competence, end_competence, active")
    .eq("id", id)
    .single();
  if (error) throw new Error(error.message);
  return data as BudgetWindowRow & { active: boolean };
}

function assertInEffect(row: BudgetWindowRow & { active: boolean }, monthStart: string) {
  if (!row.active || row.start_competence > monthStart || (row.end_competence !== null && row.end_competence < monthStart)) {
    throw new Error("Este orçamento não vale no mês aberto — recarregue a página.");
  }
}

function floorError(floor: number, subcategoryId: string | null | undefined): Error {
  return new Error(`O orçamento não pode ser menor que ${formatCurrency(floor)} — já comprometido em despesas programadas${subcategoryId ? "" : "/subcategorias"}.`);
}

/**
 * Exposes the same floor `createBudget`/`updateBudget` enforce server-side, so the client can
 * show/enforce it on the amount input directly instead of only surfacing it as a post-submit
 * error. The window is the one the save would cover: the edited row's (from `month`), or a new
 * row's. The server check below remains the source of truth.
 */
export async function getBudgetFloor(categoryId: string, subcategoryId: string | null | undefined, month: string, budgetId?: string): Promise<number> {
  const supabase = await createClient();
  const user = await getUser();
  const monthStart = startOfMonth(month);
  const end = budgetId
    ? (await getOwnBudgetRow(budgetId)).end_competence
    : await budgetWindowEndFrom(supabase, user.id, categoryId, subcategoryId, monthStart);
  return getBudgetFloorOverWindow(supabase, user.id, categoryId, subcategoryId, monthStart, end);
}

/**
 * New budget from `input.month` on — open-ended, or up to the month before a row of the same
 * line that's already planned further ahead. Floor check is a hard block (never a soft warning,
 * unlike the credit-limit pattern) — see AI_CONTEXT.md "Budget hierarchy".
 */
export async function createBudget(input: BudgetInput): Promise<{ id: string; notices: string[] }> {
  const supabase = await createClient();
  const user = await getUser();
  const monthStart = startOfMonth(input.month);
  assertEditableBudgetMonth(monthStart);

  if (await findBudgetInEffect(supabase, user.id, input.categoryId, input.subcategoryId, monthStart)) {
    throw new Error("Já existe um orçamento para essa categoria neste mês — edite o valor dele.");
  }
  const end = await budgetWindowEndFrom(supabase, user.id, input.categoryId, input.subcategoryId, monthStart);
  const floor = await getBudgetFloorOverWindow(supabase, user.id, input.categoryId, input.subcategoryId, monthStart, end);
  if (input.amount < floor) throw floorError(floor, input.subcategoryId);

  const id = await insertBudgetFrom(supabase, user.id, input.categoryId, input.subcategoryId, monthStart, input.amount);

  // Saving a subcategory budget never raises/creates the category's row — it can only end an
  // existing one that's no longer sufficient (AI_CONTEXT.md "Budgets").
  const notice = input.subcategoryId ? await deactivateCategoryBudgetIfOverCommitted(supabase, user.id, input.categoryId, monthStart) : null;
  return { id, notices: notice ? [notice] : [] };
}

/**
 * New amount from `month` (the month open on screen) on. The months before keep the old value —
 * the row is split instead of rewritten (user's rule, 2026-12-20: "não pode editar o passado").
 * Category/subcategory never change on an existing row.
 */
export async function updateBudget(id: string, input: { amount: number; month: string }): Promise<{ notices: string[] }> {
  const supabase = await createClient();
  const user = await getUser();
  const monthStart = startOfMonth(input.month);
  assertEditableBudgetMonth(monthStart);

  const row = await getOwnBudgetRow(id);
  assertInEffect(row, monthStart);
  if (row.amount === input.amount) return { notices: [] };

  const floor = await getBudgetFloorOverWindow(supabase, user.id, row.category_id, row.subcategory_id, monthStart, row.end_competence);
  if (input.amount < floor) throw floorError(floor, row.subcategory_id);

  await setBudgetAmountFrom(supabase, user.id, row, monthStart, input.amount);

  const notice = row.subcategory_id ? await deactivateCategoryBudgetIfOverCommitted(supabase, user.id, row.category_id, monthStart) : null;
  return { notices: notice ? [notice] : [] };
}

/**
 * Stops a budget from `month` on (earlier months keep it). A budget that's the committed floor
 * of a fixed expense in effect anywhere in that span can't be removed, only raised
 * (AI_CONTEXT.md "Budget hierarchy") — both the single-row delete button and the tree editor's
 * blank-field-deletes-it shortcut land here.
 */
export async function deactivateBudget(id: string, month: string): Promise<void> {
  const supabase = await createClient();
  const user = await getUser();
  const monthStart = startOfMonth(month);
  assertEditableBudgetMonth(monthStart);

  const row = await getOwnBudgetRow(id);
  assertInEffect(row, monthStart);

  let fixedExpenseQuery = supabase
    .from("fixed_expenses")
    .select("id")
    .eq("user_id", user.id)
    .or(inEffectFilter(monthStart));
  if (row.end_competence) fixedExpenseQuery = fixedExpenseQuery.lte("start_competence", row.end_competence);
  fixedExpenseQuery = row.subcategory_id
    ? fixedExpenseQuery.eq("subcategory_id", row.subcategory_id)
    : fixedExpenseQuery.eq("category_id", row.category_id).is("subcategory_id", null);
  const { data: fixedExpenses, error: feError } = await fixedExpenseQuery.limit(1);
  if (feError) throw new Error(feError.message);
  if (fixedExpenses && fixedExpenses.length > 0) {
    throw new Error("Este orçamento não pode ser excluído — há despesas programadas vinculadas a ele. Edite o valor em vez de excluir.");
  }

  await endBudgetFrom(supabase, row, monthStart);
}
