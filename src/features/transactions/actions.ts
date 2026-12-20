"use server";

import { revalidatePath } from "next/cache";
import { withNegativeBalanceGuard, isNegativeBalanceResult, type BalanceGuardOptions } from "@/lib/utils/negative-balance";
import * as transactionsService from "@/services/transactions.service";
import { transactionSchema, updateTransactionSchema, refundTransactionSchema, type TransactionInput } from "@/lib/validations/transactions";

export async function createTransactionAction(input: TransactionInput, options?: BalanceGuardOptions) {
  const parsed = transactionSchema.parse(input);
  const guarded = await withNegativeBalanceGuard(() => transactionsService.createTransaction(parsed, options));
  if (isNegativeBalanceResult(guarded)) return guarded;
  revalidatePath("/transactions");
  revalidatePath("/dashboard");
  revalidatePath("/accounts");
}

export async function updateTransactionAction(input: { id: string } & Partial<TransactionInput>, options?: BalanceGuardOptions) {
  const { id, ...rest } = updateTransactionSchema.parse(input);
  const guarded = await withNegativeBalanceGuard(() => transactionsService.updateTransaction(id, rest, options));
  if (isNegativeBalanceResult(guarded)) return guarded;
  revalidatePath("/transactions");
  revalidatePath("/dashboard");
  revalidatePath("/accounts");
  revalidatePath("/budgets");
}

export async function deleteTransactionAction(id: string, options?: BalanceGuardOptions) {
  const guarded = await withNegativeBalanceGuard(() => transactionsService.deleteTransaction(id, options));
  if (isNegativeBalanceResult(guarded)) return guarded;
  revalidatePath("/transactions");
  revalidatePath("/dashboard");
  revalidatePath("/accounts");
  revalidatePath("/cards"); // a deleted CREDIT_CARD_PAYMENT changes the card's paid amount
}

export async function refundTransactionAction(input: { transactionId: string; refundDate: string }) {
  const parsed = refundTransactionSchema.parse(input);
  await transactionsService.refundTransaction(parsed.transactionId, parsed.refundDate);
  revalidatePath("/transactions");
  revalidatePath("/dashboard");
  revalidatePath("/accounts");
  revalidatePath("/budgets");
}
