import { createClient } from "@/lib/supabase/server";
import { getUser } from "@/lib/auth/getUser";
import { startOfMonth, endOfMonth, todayIso, monthKey } from "@/lib/utils/date";
import { sumMoney } from "@/lib/utils/money";
import { reconcileFixedExpenseFloors } from "./_shared";
import { createTransaction } from "./transactions.service";
import { createCardPurchase } from "./cards.service";
import type { FixedExpenseInput } from "@/lib/validations/fixed-expenses";
import type { FixedExpenseDTO } from "@/types/dto";
import type { BalanceGuardOptions } from "@/lib/utils/negative-balance";

// Sentinel for "this amount has always applied" — what a brand-new fixed expense's first history
// row gets, and what the pre-migration backfill used, so a never-edited amount still shows
// identically in every past month (AI_CONTEXT.md "Despesas fixas — histórico de valor").
const EARLIEST_EFFECTIVE_DATE = "1970-01-01";

/**
 * Amount effective for `monthStart`, per fixed expense — the history row with the latest
 * `effective_from <= monthStart`, one query for the whole batch. Every fixed expense always has
 * at least one row (created alongside the fixed expense itself, or backfilled by migration
 * `0023`), so the `?? row.amount` fallback below should never actually trigger.
 */
async function resolveAmountsForMonth(
  supabase: Awaited<ReturnType<typeof createClient>>,
  fixedExpenseIds: string[],
  monthStart: string
): Promise<Map<string, number>> {
  const result = new Map<string, number>();
  if (fixedExpenseIds.length === 0) return result;
  const { data, error } = await supabase
    .from("fixed_expense_amount_history")
    .select("fixed_expense_id, amount, effective_from")
    .in("fixed_expense_id", fixedExpenseIds)
    .lte("effective_from", monthStart)
    .order("effective_from", { ascending: false });
  if (error) throw new Error(error.message);
  for (const row of data ?? []) {
    if (!result.has(row.fixed_expense_id)) result.set(row.fixed_expense_id, row.amount);
  }
  return result;
}

/**
 * Before the real payment lands this month, `projectedAmount` shows the planned amount as a
 * placeholder; once a real transaction (or, for a card-paid fixed expense, a linked
 * card_purchase's installment) is registered, it switches to the real value — this is what
 * avoids ever double-counting the placeholder and the real payment.
 *
 * `plannedAmount` resolves from `fixed_expense_amount_history` for the QUERIED month, never
 * `fixed_expenses.amount` directly — a fixed expense edited today only changes what shows from
 * today's month forward, past months keep showing whatever was true back then (AI_CONTEXT.md
 * "Despesas fixas — histórico de valor").
 */
export async function getFixedExpenses(month: string): Promise<FixedExpenseDTO[]> {
  const supabase = await createClient();
  const user = await getUser();
  const monthStart = startOfMonth(month);
  const monthEnd = endOfMonth(month);

  const { data: fixedExpenses, error } = await supabase
    .from("fixed_expenses")
    .select("*, categories(name), subcategories(name)")
    .eq("user_id", user.id)
    .lte("start_competence", monthStart)
    .or(`end_competence.is.null,end_competence.gte.${monthStart}`)
    .order("due_day");
  if (error) throw new Error(error.message);

  const plannedAmounts = await resolveAmountsForMonth(supabase, (fixedExpenses ?? []).map((row) => row.id), monthStart);

  const results = await Promise.all(
    (fixedExpenses ?? []).map(async (row) => {
      const plannedAmount = plannedAmounts.get(row.id) ?? row.amount;
      const [{ data: linked, error: linkedError }, { data: cardPurchases, error: purchaseError }] = await Promise.all([
        supabase.from("transactions").select("amount, date, is_exempt, description").eq("fixed_expense_id", row.id).gte("date", monthStart).lte("date", monthEnd),
        supabase.from("card_purchases").select("id, purchase_date").eq("fixed_expense_id", row.id),
      ]);
      if (linkedError) throw new Error(linkedError.message);
      if (purchaseError) throw new Error(purchaseError.message);

      // Card-paid fixed expenses are tracked by installment competence, never purchase_date —
      // same rule as every other credit card analytic (AI_CONTEXT.md "Credit Card Purchases").
      const purchaseIds = (cardPurchases ?? []).map((p) => p.id);
      let cardAmount = 0;
      let matchedPurchaseIds: string[] = [];
      if (purchaseIds.length) {
        const { data: installments, error: installmentError } = await supabase
          .from("card_installments")
          .select("amount, purchase_id")
          .in("purchase_id", purchaseIds)
          .gte("competence", monthStart)
          .lte("competence", monthEnd);
        if (installmentError) throw new Error(installmentError.message);
        cardAmount = sumMoney((installments ?? []).map((i) => i.amount));
        matchedPurchaseIds = [...new Set((installments ?? []).map((i) => i.purchase_id))];
      }

      const actualAmount = sumMoney([sumMoney((linked ?? []).map((t) => t.amount)), cardAmount]);
      // "Isento este mês" (migration 0043): a zero-amount `is_exempt` transaction settles the
      // month without money moving — paid for every purpose (out of the unpaid list, no
      // projection), with actualAmount/projectedAmount 0.
      const exemptTx = (linked ?? []).find((t) => t.is_exempt);
      const isExemptThisMonth = !!exemptTx;
      const isPaidThisMonth = actualAmount > 0 || isExemptThisMonth;
      const projectedAmount = isPaidThisMonth ? actualAmount : plannedAmount;
      const paidDate = isPaidThisMonth
        ? [
            ...(linked ?? []).map((t) => t.date),
            ...(cardPurchases ?? []).filter((p) => matchedPurchaseIds.includes(p.id)).map((p) => p.purchase_date),
          ].sort().at(-1)
        : undefined;

      return {
        id: row.id,
        name: row.name,
        categoryId: row.category_id ?? "",
        categoryName: row.categories?.name ?? "",
        subcategoryId: row.subcategory_id ?? undefined,
        subcategoryName: row.subcategories?.name ?? undefined,
        plannedAmount,
        dueDay: row.due_day,
        defaultAccountId: row.default_account_id ?? undefined,
        startCompetence: monthKey(row.start_competence),
        endCompetence: row.end_competence ? monthKey(row.end_competence) : undefined,
        actualAmount,
        projectedAmount,
        isPaidThisMonth,
        paidDate,
        isExemptThisMonth,
        exemptReason: exemptTx ? exemptTx.description ?? undefined : undefined,
        status: actualAmount > plannedAmount ? "EXCEEDED" : "OK",
      } satisfies FixedExpenseDTO;
    })
  );
  return results;
}

/**
 * A fixed expense is a committed floor on its category/subcategory's budget — see
 * AI_CONTEXT.md "Budget hierarchy". Registering or raising one never blocks; it silently
 * (from this function's perspective) creates or raises the relevant budget(s) and returns
 * human-readable notices for the UI to surface.
 */
export async function createFixedExpense(input: FixedExpenseInput): Promise<{ id: string; notices: string[] }> {
  const supabase = await createClient();
  const user = await getUser();
  const { data, error } = await supabase
    .from("fixed_expenses")
    .insert({
      user_id: user.id,
      name: input.name,
      amount: input.amount,
      category_id: input.categoryId ?? null,
      subcategory_id: input.subcategoryId ?? null,
      default_account_id: input.defaultAccountId ?? null,
      due_day: input.dueDay,
      start_competence: `${input.startCompetence}-01`,
      end_competence: input.endCompetence ? `${input.endCompetence}-01` : null,
    })
    .select("id")
    .single();
  if (error) throw new Error(error.message);

  const { error: historyError } = await supabase
    .from("fixed_expense_amount_history")
    .insert({ fixed_expense_id: data.id, amount: input.amount, effective_from: EARLIEST_EFFECTIVE_DATE });
  if (historyError) throw new Error(historyError.message);

  const notices = await reconcileFixedExpenseFloors(supabase, user.id, input.categoryId, input.subcategoryId);
  return { id: data.id, notices };
}

/**
 * A changed `amount` never rewrites history — it takes effect from THIS real calendar month
 * forward only (AI_CONTEXT.md "Despesas fixas — histórico de valor"): `fixed_expenses.amount`
 * still gets the new value (it's the "current" cache, used e.g. to prefill the edit form and by
 * the budget-floor reconciliation below, which only ever looks at the current/next month anyway),
 * but `getFixedExpenses` for a PAST month keeps resolving whatever was true back then via
 * `fixed_expense_amount_history`. Editing the amount more than once within the same real month
 * corrects that same starting point (upsert on `(fixed_expense_id, effective_from)`), not a
 * second one.
 */
export async function updateFixedExpense(id: string, input: Partial<FixedExpenseInput>): Promise<{ notices: string[] }> {
  const supabase = await createClient();
  const user = await getUser();

  const { data: existing, error: fetchError } = await supabase
    .from("fixed_expenses")
    .select("category_id, subcategory_id, amount")
    .eq("id", id)
    .single();
  if (fetchError) throw new Error(fetchError.message);

  const { error } = await supabase
    .from("fixed_expenses")
    .update({
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.amount !== undefined ? { amount: input.amount } : {}),
      ...(input.categoryId !== undefined ? { category_id: input.categoryId } : {}),
      ...(input.subcategoryId !== undefined ? { subcategory_id: input.subcategoryId } : {}),
      ...(input.defaultAccountId !== undefined ? { default_account_id: input.defaultAccountId } : {}),
      ...(input.dueDay !== undefined ? { due_day: input.dueDay } : {}),
      ...(input.startCompetence !== undefined ? { start_competence: `${input.startCompetence}-01` } : {}),
      ...(input.endCompetence !== undefined ? { end_competence: input.endCompetence ? `${input.endCompetence}-01` : null } : {}),
    })
    .eq("id", id);
  if (error) throw new Error(error.message);

  if (input.amount !== undefined && input.amount !== existing.amount) {
    const { error: historyError } = await supabase
      .from("fixed_expense_amount_history")
      .upsert(
        { fixed_expense_id: id, amount: input.amount, effective_from: startOfMonth(todayIso()) },
        { onConflict: "fixed_expense_id,effective_from" }
      );
    if (historyError) throw new Error(historyError.message);
  }

  const categoryId = input.categoryId !== undefined ? input.categoryId : existing.category_id;
  const subcategoryId = input.subcategoryId !== undefined ? input.subcategoryId : existing.subcategory_id;
  const notices = await reconcileFixedExpenseFloors(supabase, user.id, categoryId, subcategoryId);
  return { notices };
}

/**
 * Registers the real payment for a fixed expense, linked via fixed_expense_id — switches its
 * projectedAmount from planned to actual (see getFixedExpenses above). Defaults the description
 * server-side when left blank, same pattern as registerCardPayment/addDebtTransaction.
 *
 * The account's own type — never the client's say-so — decides how the payment is recorded:
 * a CASH/BANK account gets a plain EXPENSE transaction, exactly as before. A CREDIT_CARD account
 * instead registers a single-installment (1x) card purchase dated `input.date`, so it flows
 * through the normal card_purchases -> card_installments pipeline (competence-driven, same as
 * any other card purchase) instead of a fake plain expense against an account type transactions
 * was never meant to touch directly. The competence month is never computed here — it's whatever
 * createCardPurchase already derives from the card's closing_day/due_day (see AI_CONTEXT.md
 * "Credit Card Purchases": a purchase made after the invoice already closed rolls to next month).
 */
export async function payFixedExpense(input: {
  fixedExpenseId: string;
  originAccountId: string;
  amount: number;
  date: string;
  description?: string;
  categoryId?: string | null;
  subcategoryId?: string | null;
}, options?: BalanceGuardOptions): Promise<void> {
  if (!(input.amount > 0)) throw new Error("Valor deve ser maior que zero");
  const supabase = await createClient();
  const [{ data: expense }, { data: account, error: accountError }] = await Promise.all([
    supabase.from("fixed_expenses").select("name").eq("id", input.fixedExpenseId).single(),
    supabase.from("accounts").select("type").eq("id", input.originAccountId).single(),
  ]);
  if (accountError) throw new Error(accountError.message);
  const description = input.description || `Pagamento — ${expense?.name ?? ""}`.trim();

  if (account.type === "CREDIT_CARD") {
    await createCardPurchase({
      creditCardId: input.originAccountId,
      amount: input.amount,
      purchaseDate: input.date,
      description,
      categoryId: input.categoryId ?? undefined,
      subcategoryId: input.subcategoryId ?? undefined,
      installments: 1,
      fixedExpenseId: input.fixedExpenseId,
    });
    return;
  }

  await createTransaction({
    type: "EXPENSE",
    originAccountId: input.originAccountId,
    amount: input.amount,
    date: input.date,
    description,
    categoryId: input.categoryId ?? undefined,
    subcategoryId: input.subcategoryId ?? undefined,
    fixedExpenseId: input.fixedExpenseId,
  }, options);
}

/**
 * "Isento este mês" (migration 0043, AI_CONTEXT.md "Despesas Programadas — isenção") — settles
 * `month` for a fixed expense without money moving: a zero-amount EXPENSE with `is_exempt = true`,
 * linked via `fixed_expense_id`, no account (nothing left any account). It's the ONLY way the
 * system ever writes amount 0 — the DB CHECK allows 0 only with `is_exempt`. Dated on the expense's
 * due day inside `month` (clamped to the month's last day), so it always lands in the month being
 * exempted, whatever today is. The reason is optional and goes in `description`; blank defaults
 * to "Isento — {nome}". Undone by `cancelFixedExpensePayment` like any payment.
 */
export async function exemptFixedExpense(input: { fixedExpenseId: string; month: string; reason?: string }): Promise<void> {
  const supabase = await createClient();
  const user = await getUser();
  const { data: expense, error } = await supabase
    .from("fixed_expenses")
    .select("name, due_day, category_id, subcategory_id")
    .eq("id", input.fixedExpenseId)
    .single();
  if (error) throw new Error(error.message);

  const monthStart = startOfMonth(`${input.month}-01`);
  const monthEnd = endOfMonth(monthStart);
  const dueDate = `${input.month}-${String(expense.due_day).padStart(2, "0")}`;
  const date = dueDate > monthEnd ? monthEnd : dueDate;
  const reason = input.reason?.trim();

  const { error: insertError } = await supabase.from("transactions").insert({
    user_id: user.id,
    type: "EXPENSE",
    origin_account_id: null,
    destination_account_id: null,
    amount: 0,
    date,
    description: reason ? `Isento — ${expense.name}: ${reason}` : `Isento — ${expense.name}`,
    category_id: expense.category_id,
    subcategory_id: expense.subcategory_id,
    fixed_expense_id: input.fixedExpenseId,
    is_exempt: true,
  });
  if (insertError) throw new Error(insertError.message);
}

/**
 * Candidatas pra "Vincular lançamento existente" (AI_CONTEXT.md "Despesas fixas — vincular
 * pagamento já lançado") — despesas do usuário ainda sem fixed_expense_id nenhum, filtradas pela
 * categoria da despesa fixa quando ela tem uma (o caso comum: um pagamento lançado manualmente
 * antes de existir a despesa fixa, ou depois de recriá-la, normalmente já está na categoria
 * certa). Sem filtro de categoria quando a despesa fixa não tem uma.
 *
 * Busca nas DUAS tabelas onde uma despesa pode ter sido lançada — `transactions` (EXPENSE,
 * CASH/BANK) e `card_purchases` (cartão) — já que `payFixedExpense` também pode gerar uma
 * card_purchases (AI_CONTEXT.md "Fixed Expenses"). Uma despesa fixa tipicamente cobrada no
 * cartão (ex: assinatura em streaming) só teria candidatas na segunda tabela; buscar só em
 * `transactions` deixava essas invisíveis.
 */
export async function getUnlinkedExpenseCandidates(
  categoryId: string | null
): Promise<{ id: string; date: string; description: string; amount: number; source: "transaction" | "purchase" }[]> {
  const supabase = await createClient();
  const user = await getUser();

  let txQuery = supabase
    .from("transactions")
    .select("id, date, description, amount")
    .eq("user_id", user.id)
    .eq("type", "EXPENSE")
    .eq("is_exempt", false)
    .is("fixed_expense_id", null)
    .order("date", { ascending: false })
    .limit(50);
  if (categoryId) txQuery = txQuery.eq("category_id", categoryId);

  let purchaseQuery = supabase
    .from("card_purchases")
    .select("id, purchase_date, description, amount")
    .eq("user_id", user.id)
    .is("fixed_expense_id", null)
    .order("purchase_date", { ascending: false })
    .limit(50);
  if (categoryId) purchaseQuery = purchaseQuery.eq("category_id", categoryId);

  const [{ data: transactions, error: txError }, { data: purchases, error: purchaseError }] = await Promise.all([txQuery, purchaseQuery]);
  if (txError) throw new Error(txError.message);
  if (purchaseError) throw new Error(purchaseError.message);

  const fromTransactions = (transactions ?? []).map((row) => ({
    id: row.id,
    date: row.date,
    description: row.description ?? "",
    amount: row.amount,
    source: "transaction" as const,
  }));
  const fromPurchases = (purchases ?? []).map((row) => ({
    id: row.id,
    date: row.purchase_date,
    description: row.description ?? "",
    amount: row.amount,
    source: "purchase" as const,
  }));

  return [...fromTransactions, ...fromPurchases].sort((a, b) => (a.date < b.date ? 1 : -1));
}

/**
 * Vincula um lançamento já existente (lançado manualmente, sem passar por payFixedExpense) a
 * uma despesa fixa — pro caso de recriar uma despesa fixa apagada por engano e não perder o
 * rastro de um pagamento que já tinha sido registrado. `source` decide qual tabela recebe o
 * `fixed_expense_id` (transactions ou card_purchases) — o registro em si (valor/data/categoria)
 * nunca é tocado.
 */
export async function linkExistingTransaction(fixedExpenseId: string, id: string, source: "transaction" | "purchase" = "transaction"): Promise<void> {
  const supabase = await createClient();
  const table = source === "purchase" ? "card_purchases" : "transactions";
  const { error } = await supabase.from(table).update({ fixed_expense_id: fixedExpenseId }).eq("id", id);
  if (error) throw new Error(error.message);
}

/**
 * Rolls back this month's payment for a fixed expense — the counterpart to payFixedExpense,
 * for when a payment was registered by mistake (wrong test data, wrong account, etc.) and the
 * fixed expense needs to go back to "not paid" rather than staying wrongly marked as settled.
 * Deletes whatever real record(s) `payFixedExpense` created for that month: linked `transactions`
 * rows (CASH/BANK payments) dated in the month, and linked `card_purchases` rows (CREDIT_CARD
 * payments) whose `purchase_date` — the payment date, NOT the installment competence — falls in
 * the month. Matching by competence was a bug: when the card's invoice had already closed, the 1x
 * installment bills to the *next* month, so `cancelFixedExpensePayment(id, currentMonth)` found
 * nothing and left the purchase alive. `card_installments` cascade-delete with their purchase.
 */
export async function cancelFixedExpensePayment(fixedExpenseId: string, month: string): Promise<void> {
  const supabase = await createClient();
  const user = await getUser();
  const monthStart = startOfMonth(month);
  const monthEnd = endOfMonth(month);

  const { data: linkedTx, error: txError } = await supabase
    .from("transactions")
    .select("id")
    .eq("user_id", user.id)
    .eq("fixed_expense_id", fixedExpenseId)
    .gte("date", monthStart)
    .lte("date", monthEnd);
  if (txError) throw new Error(txError.message);
  if (linkedTx?.length) {
    const { error } = await supabase.from("transactions").delete().in("id", linkedTx.map((t) => t.id));
    if (error) throw new Error(error.message);
  }

  const { data: cardPurchases, error: cpError } = await supabase
    .from("card_purchases")
    .select("id")
    .eq("user_id", user.id)
    .eq("fixed_expense_id", fixedExpenseId)
    .gte("purchase_date", monthStart)
    .lte("purchase_date", monthEnd);
  if (cpError) throw new Error(cpError.message);
  const purchaseIds = (cardPurchases ?? []).map((p) => p.id);
  if (purchaseIds.length) {
    const { error } = await supabase.from("card_purchases").delete().in("id", purchaseIds);
    if (error) throw new Error(error.message);
  }
}

/**
 * Hard delete — fixed_expenses dropped the `active` soft-delete convention (migration `0028`,
 * at the user's request). A "despesa programada" that's excluída must genuinely stop existing,
 * not linger hidden while still holding a `fixed_expense_id` on whatever real transaction/card
 * purchase it paid — that dangling link was exactly the bug: a user who deletes a fixed expense
 * by mistake (or on purpose, meaning to recreate it) could never re-link that old payment via
 * "Vincular lançamento existente", because it never showed up as unlinked.
 *
 * `transactions.fixed_expense_id`/`card_purchases.fixed_expense_id` are `ON DELETE SET NULL`
 * (schema.sql), so this DELETE never touches the real transaction/purchase — it only clears the
 * link, leaving the record clean and available to be re-linked to a newly recreated fixed
 * expense. `fixed_expense_amount_history` cascades away with it — that history only ever meant
 * anything in relation to this specific fixed expense.
 */
export async function deleteFixedExpense(id: string): Promise<void> {
  const supabase = await createClient();
  const { error } = await supabase.from("fixed_expenses").delete().eq("id", id);
  if (error) throw new Error(error.message);
}
