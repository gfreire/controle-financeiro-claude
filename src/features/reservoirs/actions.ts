"use server";

import { revalidatePath } from "next/cache";
import { withNegativeBalanceGuard, isNegativeBalanceResult, type BalanceGuardOptions } from "@/lib/utils/negative-balance";
import * as reservoirsService from "@/services/reservoirs.service";
import {
  reservoirSchema,
  updateReservoirSchema,
  reservoirAccrualSchema,
  updateReservoirAccrualSchema,
  reservoirWithdrawalSchema,
  type ReservoirInput,
  type UpdateReservoirInput,
  type ReservoirAccrualInput,
  type UpdateReservoirAccrualInput,
  type ReservoirWithdrawalInput,
} from "@/lib/validations/reservoirs";

export async function createReservoirAction(input: ReservoirInput) {
  const parsed = reservoirSchema.parse(input);
  await reservoirsService.createReservoir(parsed);
  revalidatePath("/reservoirs");
}

export async function updateReservoirAction(input: UpdateReservoirInput) {
  const parsed = updateReservoirSchema.parse(input);
  await reservoirsService.updateReservoir(parsed);
  revalidatePath("/reservoirs");
}

export async function addReservoirAccrualAction(input: ReservoirAccrualInput) {
  const parsed = reservoirAccrualSchema.parse(input);
  await reservoirsService.addReservoirTransaction(parsed);
  revalidatePath("/reservoirs");
}

export async function updateReservoirAccrualAction(input: UpdateReservoirAccrualInput) {
  const parsed = updateReservoirAccrualSchema.parse(input);
  await reservoirsService.updateReservoirTransaction(parsed);
  revalidatePath("/reservoirs");
}

export async function withdrawReservoirAction(input: ReservoirWithdrawalInput) {
  const parsed = reservoirWithdrawalSchema.parse(input);
  await reservoirsService.withdrawReservoir(parsed);
  revalidatePath("/reservoirs");
  revalidatePath("/dashboard");
  revalidatePath("/accounts");
}

export async function deleteReservoirTransactionAction(id: string, options?: BalanceGuardOptions) {
  const guarded = await withNegativeBalanceGuard(() => reservoirsService.deleteReservoirTransaction(id, options));
  if (isNegativeBalanceResult(guarded)) return guarded;
  revalidatePath("/reservoirs");
  revalidatePath("/dashboard");
  revalidatePath("/accounts");
}

export async function deleteReservoirAction(id: string) {
  await reservoirsService.deleteReservoir(id);
  revalidatePath("/reservoirs");
}
