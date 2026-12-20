"use server";

import { revalidatePath } from "next/cache";
import { withNegativeBalanceGuard, isNegativeBalanceResult, type BalanceGuardOptions } from "@/lib/utils/negative-balance";
import * as cardsService from "@/services/cards.service";
import { cardPurchaseSchema, updateCardPurchaseSchema, cardPaymentSchema, refundCardPurchaseSchema, advancePurchaseInstallmentsSchema, purchaseInstallmentCompetencesSchema, cardCreditSchema, updateCardPaymentSchema, type UpdateCardPaymentInput, type CardCreditInput, type CardPurchaseInput, type CardPaymentInput } from "@/lib/validations/cards";

export async function createCardPurchaseAction(input: CardPurchaseInput) {
  const parsed = cardPurchaseSchema.parse(input);
  await cardsService.createCardPurchase(parsed);
  revalidatePath("/cards");
  revalidatePath("/dashboard");
}

export async function updateCardPurchaseAction(id: string, input: Partial<CardPurchaseInput>) {
  const parsed = updateCardPurchaseSchema.parse({ id, ...input });
  await cardsService.updateCardPurchase(id, parsed);
  revalidatePath("/cards");
  revalidatePath("/dashboard");
}

export async function deleteCardPurchaseAction(id: string) {
  await cardsService.deleteCardPurchase(id);
  revalidatePath("/cards");
  revalidatePath("/dashboard");
}

export async function registerCardPaymentAction(input: CardPaymentInput, options?: BalanceGuardOptions) {
  const parsed = cardPaymentSchema.parse(input);
  const guarded = await withNegativeBalanceGuard(() => cardsService.registerCardPayment(parsed, options));
  if (isNegativeBalanceResult(guarded)) return guarded;
  revalidatePath("/cards");
  revalidatePath("/accounts");
  revalidatePath("/dashboard");
}

export async function updateCardPaymentAction(input: UpdateCardPaymentInput, options?: BalanceGuardOptions) {
  const parsed = updateCardPaymentSchema.parse(input);
  const guarded = await withNegativeBalanceGuard(() => cardsService.updateCardPayment(parsed, options));
  if (isNegativeBalanceResult(guarded)) return guarded;
  revalidatePath("/cards");
  revalidatePath("/accounts");
  revalidatePath("/dashboard");
  revalidatePath("/transactions");
}

export async function refundCardPurchaseAction(input: { purchaseId: string; refundDate: string }) {
  const parsed = refundCardPurchaseSchema.parse(input);
  await cardsService.refundCardPurchase(parsed.purchaseId, parsed.refundDate);
  revalidatePath("/cards");
  revalidatePath("/accounts");
  revalidatePath("/dashboard");
}

export async function advancePurchaseInstallmentsAction(input: { purchaseId: string; count: number }) {
  const parsed = advancePurchaseInstallmentsSchema.parse(input);
  await cardsService.advancePurchaseInstallments(parsed.purchaseId, parsed.count);
  revalidatePath("/cards");
  revalidatePath("/dashboard");
}

export async function getPurchaseInstallmentScheduleAction(purchaseId: string) {
  return cardsService.getPurchaseInstallmentSchedule(purchaseId);
}

export async function updatePurchaseInstallmentCompetencesAction(input: { purchaseId: string; items: { id: string; competenceMonth: string }[] }) {
  const parsed = purchaseInstallmentCompetencesSchema.parse(input);
  await cardsService.updatePurchaseInstallmentCompetences(parsed.purchaseId, parsed.items);
  revalidatePath("/cards");
  revalidatePath("/accounts");
  revalidatePath("/dashboard");
}

export async function registerCardCreditAction(input: CardCreditInput) {
  const parsed = cardCreditSchema.parse(input);
  await cardsService.registerCardCredit(parsed);
  revalidatePath("/cards");
  revalidatePath("/accounts");
  revalidatePath("/dashboard");
}

export async function deleteCardCreditAction(id: string) {
  await cardsService.deleteCardCredit(id);
  revalidatePath("/cards");
  revalidatePath("/accounts");
  revalidatePath("/dashboard");
}
