"use server";

import { revalidatePath } from "next/cache";
import * as cardsService from "@/services/cards.service";
import { cardPurchaseSchema, updateCardPurchaseSchema, cardPaymentSchema, refundCardPurchaseSchema, advancePurchaseInstallmentsSchema, purchaseInstallmentCompetencesSchema, cardCreditSchema, type CardCreditInput, type CardPurchaseInput, type CardPaymentInput } from "@/lib/validations/cards";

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

export async function registerCardPaymentAction(input: CardPaymentInput) {
  const parsed = cardPaymentSchema.parse(input);
  await cardsService.registerCardPayment(parsed);
  revalidatePath("/cards");
  revalidatePath("/accounts");
  revalidatePath("/dashboard");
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
