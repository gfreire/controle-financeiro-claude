import { createClient } from "@/lib/supabase/server";
import { getUser } from "@/lib/auth/getUser";
import type { TransactionInput } from "@/lib/validations/transactions";
import type { TransactionViewDTO } from "@/types/dto";
import type { TransactionRow, AccountType } from "@/types/database";
import type { BalanceGuardOptions } from "@/lib/utils/negative-balance";
import { assertMovementKeepsBalance } from "./balance-guard";
import { getCardInstallmentRows } from "./dashboard.service";
import { getCardCreditRows } from "./cards.service";

export type TransactionFilters = {
  periodStart?: string;
  periodEnd?: string;
  /** Any of these (multi-select filters on Movimentações). Empty = no restriction. */
  accountIds?: string[];
  categoryIds?: string[];
  subcategoryIds?: string[];
  type?: "INCOME" | "EXPENSE" | "TRANSFER" | "CREDIT_CARD_PAYMENT" | "RESERVE" | "REDEEM";
};

/** Default description of a TRANSFER left blank — same idea as registerCardPayment's "Pagamento da
 *  fatura do cartão {nome}": without it the row shows as "Sem descrição" in the Explorer. */
const TRANSFER_DEFAULT_DESCRIPTION = "Transferência entre contas";

function resolveDescription(type: TransactionInput["type"] | undefined, description: string | null | undefined): string | null {
  const trimmed = description?.trim();
  if (trimmed) return trimmed;
  return type === "TRANSFER" ? TRANSFER_DEFAULT_DESCRIPTION : null;
}

export async function createTransaction(input: TransactionInput, options?: BalanceGuardOptions): Promise<string> {
  const supabase = await createClient();
  const user = await getUser();

  const sides = sidesAndCategoryForType(input);
  await assertMovementKeepsBalance(
    { added: [{ origin_account_id: sides.origin_account_id, destination_account_id: sides.destination_account_id, amount: input.amount }] },
    options
  );

  const { data, error } = await supabase
    .from("transactions")
    .insert({
      user_id: user.id,
      type: input.type,
      amount: input.amount,
      date: input.date,
      description: resolveDescription(input.type, input.description),
      ...sides,
      fixed_expense_id: input.fixedExpenseId ?? null,
      recurring_income_id: input.recurringIncomeId ?? null,
    })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return data.id;
}

/**
 * The sides/category a row of this `type` may have — used by every create and by an edit that carries
 * `type` (the full-edit dialog always does). A side the type doesn't use is dropped even when the
 * caller sent it: the create form once sent its hidden, pre-filled origin on an INCOME, which was
 * saved as in and out of the same account. On an edit an omitted field means "none", not "keep";
 * otherwise switching
 * INCOME → EXPENSE kept the old destination_account_id, and getAccountBalance (which sums both
 * sides regardless of type) cancelled the expense out; likewise an INCOME category stayed on an
 * EXPENSE row.
 */
function sidesAndCategoryForType(input: Partial<TransactionInput>): {
  origin_account_id: string | null;
  destination_account_id: string | null;
  category_id?: string | null;
  subcategory_id?: string | null;
} {
  const origin = input.originAccountId ?? null;
  const destination = input.destinationAccountId ?? null;
  switch (input.type) {
    case "INCOME":
      return { origin_account_id: null, destination_account_id: destination, category_id: input.categoryId ?? null, subcategory_id: null };
    case "EXPENSE":
      return { origin_account_id: origin, destination_account_id: null, category_id: input.categoryId ?? null, subcategory_id: input.subcategoryId ?? null };
    default:
      return { origin_account_id: origin, destination_account_id: destination };
  }
}

export async function updateTransaction(id: string, input: Partial<TransactionInput>, options?: BalanceGuardOptions): Promise<void> {
  const supabase = await createClient();
  const patch: Record<string, unknown> = {};
  if (input.type !== undefined) patch.type = input.type;
  if (input.originAccountId !== undefined) patch.origin_account_id = input.originAccountId;
  if (input.destinationAccountId !== undefined) patch.destination_account_id = input.destinationAccountId;
  if (input.amount !== undefined) patch.amount = input.amount;
  if (input.date !== undefined) patch.date = input.date;
  if (input.description !== undefined) {
    // A partial update (e.g. the Explorer's inline description edit) may omit `type` — read it
    // only when the description was cleared and the type isn't known from the input.
    let type = input.type;
    if (!input.description?.trim() && type === undefined) {
      const { data } = await supabase.from("transactions").select("type").eq("id", id).single();
      type = data?.type;
    }
    patch.description = resolveDescription(type, input.description);
  }
  if (input.categoryId !== undefined) patch.category_id = input.categoryId;
  if (input.subcategoryId !== undefined) patch.subcategory_id = input.subcategoryId;
  if (input.type !== undefined) Object.assign(patch, sidesAndCategoryForType(input));

  // Only an edit that touches amount or either side can move a balance (an inline description or
  // category edit never does) — skip the extra read otherwise.
  if ("amount" in patch || "origin_account_id" in patch || "destination_account_id" in patch) {
    const { data: before, error: beforeError } = await supabase
      .from("transactions")
      .select("origin_account_id, destination_account_id, amount")
      .eq("id", id)
      .single();
    if (beforeError) throw new Error(beforeError.message);
    const after = {
      origin_account_id: "origin_account_id" in patch ? (patch.origin_account_id as string | null) : before.origin_account_id,
      destination_account_id: "destination_account_id" in patch ? (patch.destination_account_id as string | null) : before.destination_account_id,
      amount: "amount" in patch ? (patch.amount as number) : before.amount,
    };
    await assertMovementKeepsBalance({ removed: [before], added: [after] }, options);
  }

  const { error } = await supabase.from("transactions").update(patch).eq("id", id);
  if (error) throw new Error(error.message);
}

/**
 * Deleting a CREDIT_CARD_PAYMENT also deletes its `card_payments` row — the two are one payment
 * (insertCardPayment in cards.service writes both). The FK card_payments.transaction_id has no
 * ON DELETE, so deleting only the transaction failed with
 * "violates foreign key constraint card_payments_transaction_id_fkey" (bug of 2026-12-18). The
 * card_payments row goes first; if the transaction delete then fails, it's put back so the
 * card's balance never loses a payment whose money still left the account.
 */
export async function deleteTransaction(id: string, options?: BalanceGuardOptions): Promise<void> {
  const supabase = await createClient();
  const { data: row, error: rowError } = await supabase
    .from("transactions")
    .select("type, origin_account_id, destination_account_id, amount")
    .eq("id", id)
    .single();
  if (rowError) throw new Error(rowError.message);

  await assertMovementKeepsBalance({ removed: [row] }, options);

  let removedPayment: Record<string, unknown> | null = null;
  if (row.type === "CREDIT_CARD_PAYMENT") {
    const { data: payment, error: paymentError } = await supabase.from("card_payments").select("*").eq("transaction_id", id).maybeSingle();
    if (paymentError) throw new Error(paymentError.message);
    if (payment) {
      const { error: deletePaymentError } = await supabase.from("card_payments").delete().eq("id", payment.id);
      if (deletePaymentError) throw new Error(deletePaymentError.message);
      removedPayment = payment;
    }
  }

  const { error } = await supabase.from("transactions").delete().eq("id", id);
  if (error) {
    if (removedPayment) await supabase.from("card_payments").insert(removedPayment);
    throw new Error(error.message);
  }
}

/**
 * Estorno integral de uma despesa fora do cartão (AI_CONTEXT.md "Estorno") — mais simples que a
 * versão de cartão, já que dinheiro real volta pra uma conta real de verdade: reclassifica a
 * despesa original para a categoria system "Estorno" (EXPENSE) e cria uma nova transação de
 * RECEITA, categoria "Estorno" (INCOME), no mesmo valor, creditada na mesma conta de origem —
 * datada de quando o estorno realmente aconteceu (pode ser meses depois), nunca reescrevendo o
 * lançamento original. Bloqueia um segundo estorno checando se a despesa já está categorizada
 * como "Estorno".
 */
export async function refundTransaction(transactionId: string, refundDate: string): Promise<void> {
  const supabase = await createClient();
  const user = await getUser();

  const { data: original, error: originalError } = await supabase
    .from("transactions")
    .select("id, type, amount, origin_account_id, description, category_id")
    .eq("id", transactionId)
    .single();
  if (originalError) throw new Error(originalError.message);
  if (original.type !== "EXPENSE") throw new Error("Só é possível estornar uma despesa.");

  const [{ data: expenseCategory, error: expenseCategoryError }, { data: incomeCategory, error: incomeCategoryError }] = await Promise.all([
    supabase.from("categories").select("id").eq("is_system", true).eq("name", "Estorno").eq("type", "EXPENSE").single(),
    supabase.from("categories").select("id").eq("is_system", true).eq("name", "Estorno").eq("type", "INCOME").single(),
  ]);
  if (expenseCategoryError) throw new Error(expenseCategoryError.message);
  if (incomeCategoryError) throw new Error(incomeCategoryError.message);

  if (original.category_id === expenseCategory.id) throw new Error("Este lançamento já foi estornado.");

  const { error: updateError } = await supabase
    .from("transactions")
    .update({ category_id: expenseCategory.id, subcategory_id: null })
    .eq("id", transactionId);
  if (updateError) throw new Error(updateError.message);

  const { error: insertError } = await supabase.from("transactions").insert({
    user_id: user.id,
    type: "INCOME",
    destination_account_id: original.origin_account_id,
    amount: original.amount,
    date: refundDate,
    category_id: incomeCategory.id,
    description: `Estorno — ${original.description || "lançamento"}`,
    refund_of_transaction_id: transactionId,
  });
  if (insertError) throw new Error(insertError.message);
}

/**
 * Transações' list (owner's call, 2026-12-21: "exibir tudo nela, como no dashboard"): every
 * `transactions` row of the period, of every type, plus the card installments billed in the
 * period's invoices — dated on the purchase date, exactly like the dashboard Explorer. Card
 * credits and refunds landing on those invoices are listed too (INCOME, green). A type filter keeps
 * only the matching side; an account filter keeps only the chosen cards' rows. Newest first.
 */
export async function getMonthMovements(filters: TransactionFilters & { periodStart: string; periodEnd: string }): Promise<TransactionViewDTO[]> {
  const uuid = /^[0-9a-f-]{36}$/i;
  const clean = (ids?: string[]) => {
    const kept = ids?.filter((id) => uuid.test(id));
    return kept?.length ? kept : undefined;
  };
  const withCards = !filters.type || filters.type === "EXPENSE";
  // A credit has no subcategory, so a subcategory filter drops it.
  const withCredits = (!filters.type || filters.type === "INCOME") && !clean(filters.subcategoryIds);
  const [rows, cardRows, creditRows] = await Promise.all([
    getTransactions(filters),
    withCards
      ? getCardInstallmentRows({
          periodStart: filters.periodStart,
          periodEnd: filters.periodEnd,
          accounts: clean(filters.accountIds),
          categories: clean(filters.categoryIds),
          subcategories: clean(filters.subcategoryIds),
        })
      : Promise.resolve([] as TransactionViewDTO[]),
    withCredits
      ? getCardCreditRows({
          periodStart: filters.periodStart,
          periodEnd: filters.periodEnd,
          accounts: clean(filters.accountIds),
          categories: clean(filters.categoryIds),
        })
      : Promise.resolve([] as TransactionViewDTO[]),
  ]);
  return [...rows, ...cardRows, ...creditRows].sort((a, b) => b.date.localeCompare(a.date));
}

export async function getTransactions(filters: TransactionFilters = {}): Promise<TransactionViewDTO[]> {
  const supabase = await createClient();
  const user = await getUser();

  let query = supabase
    .from("transactions")
    .select(
      "id, date, description, type, amount, category_id, subcategory_id, origin_account_id, destination_account_id, categories(name), subcategories(name), origin:accounts!transactions_origin_account_id_fkey(name, type), destination:accounts!transactions_destination_account_id_fkey(name, type)"
    )
    .eq("user_id", user.id)
    .order("date", { ascending: false });

  if (filters.periodStart) query = query.gte("date", filters.periodStart);
  if (filters.periodEnd) query = query.lte("date", filters.periodEnd);
  if (filters.categoryIds?.length) query = query.in("category_id", filters.categoryIds);
  if (filters.subcategoryIds?.length) query = query.in("subcategory_id", filters.subcategoryIds);
  if (filters.type) query = query.eq("type", filters.type);
  if (filters.accountIds?.length) {
    // ids come from the URL — keep only uuid-shaped tokens before they go into the .or() string.
    const ids = filters.accountIds.filter((id) => /^[0-9a-f-]{36}$/i.test(id)).join(",");
    if (ids) query = query.or(`origin_account_id.in.(${ids}),destination_account_id.in.(${ids})`);
  }

  const { data: rawData, error } = await query;
  if (error) throw new Error(error.message);
  const data = (rawData ?? []) as unknown as Array<{
    id: string;
    date: string;
    description: string | null;
    type: TransactionRow["type"];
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

  return data.map((row) => ({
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
    ...(row.origin && row.destination
      ? { destinationAccount: row.destination.name, destinationAccountType: row.destination.type }
      : {}),
  }));
}
