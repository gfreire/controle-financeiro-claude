"use server";

import { revalidatePath } from "next/cache";
import { withNegativeBalanceGuard, isNegativeBalanceResult, type BalanceGuardOptions } from "@/lib/utils/negative-balance";
import * as debtsService from "@/services/debts.service";
import {
  debtSchema,
  updateDebtSchema,
  debtTransactionSchema,
  updateDebtTransactionSchema,
  type DebtInput,
  type UpdateDebtInput,
  type DebtTransactionInput,
  type UpdateDebtTransactionInput,
} from "@/lib/validations/debts";

// The three `debts.kind` values each have their own screen since 2026-08-29 — any debt mutation
// can affect whichever one is being viewed, so revalidate all three.
const DEBT_PATHS = ["/debts", "/overdue-bills", "/installment-plans"] as const;
function revalidateDebtPaths() {
  for (const p of DEBT_PATHS) revalidatePath(p);
}

export async function createDebtAction(input: DebtInput, options?: BalanceGuardOptions) {
  const parsed = debtSchema.parse(input);
  const guarded = await withNegativeBalanceGuard(() => debtsService.createDebt(parsed, options));
  if (isNegativeBalanceResult(guarded)) return guarded;
  revalidateDebtPaths();
  // A PERSONAL debt can open with a linked money movement (openingAccountId) — that touches an
  // account balance and the dashboard, same as addDebtTransactionAction.
  revalidatePath("/dashboard");
  revalidatePath("/accounts");
}

export async function updateDebtAction(input: UpdateDebtInput) {
  const { id, ...rest } = updateDebtSchema.parse(input);
  await debtsService.updateDebt(id, rest);
  revalidateDebtPaths();
}

export async function addDebtTransactionAction(input: DebtTransactionInput, options?: BalanceGuardOptions) {
  const parsed = debtTransactionSchema.parse(input);
  const result = await withNegativeBalanceGuard(() => debtsService.addDebtTransaction(parsed, options));
  if (isNegativeBalanceResult(result)) return result;
  revalidateDebtPaths();
  revalidatePath("/dashboard");
  revalidatePath("/accounts");
  return result;
}

export async function updateDebtTransactionAction(input: UpdateDebtTransactionInput, options?: BalanceGuardOptions) {
  const parsed = updateDebtTransactionSchema.parse(input);
  const result = await withNegativeBalanceGuard(() => debtsService.updateDebtTransaction(parsed, options));
  if (isNegativeBalanceResult(result)) return result;
  revalidateDebtPaths();
  revalidatePath("/dashboard");
  revalidatePath("/accounts");
  return result;
}

export async function deleteDebtTransactionAction(id: string, options?: BalanceGuardOptions) {
  const guarded = await withNegativeBalanceGuard(() => debtsService.deleteDebtTransaction(id, options));
  if (isNegativeBalanceResult(guarded)) return guarded;
  revalidateDebtPaths();
  revalidatePath("/dashboard");
  revalidatePath("/accounts");
}

export async function deactivateDebtAction(id: string) {
  await debtsService.deactivateDebt(id);
  revalidateDebtPaths();
}
