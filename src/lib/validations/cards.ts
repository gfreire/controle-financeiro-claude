import { z } from "zod";

export const cardPurchaseSchema = z.object({
  creditCardId: z.string().uuid(),
  amount: z.number().positive("Valor deve ser maior que zero"),
  purchaseDate: z.string().min(1),
  description: z.string().max(500).optional().nullable(),
  categoryId: z.string().uuid().optional().nullable(),
  subcategoryId: z.string().uuid().optional().nullable(),
  installments: z.number().int().min(1).max(48),
  isReservoir: z.boolean().optional(),
  // "YYYY-MM" override for the first installment's competence month — defaults to the
  // closing_day-derived month, but the user can pick a different one directly.
  firstCompetenceMonth: z.string().regex(/^\d{4}-\d{2}$/).optional(),
  // Set only when this purchase is how a fixed expense gets paid on this card (always 1x) —
  // see fixed-expenses.service.ts#payFixedExpense.
  fixedExpenseId: z.string().uuid().optional().nullable(),
  // "YYYY-MM" — set only for a backfilled/retroactive purchase ("já paguei até este mês").
  // Marks a contiguous prefix of the generated installments (by competence) as already paid
  // outside the system — see cards.service.ts#createCardPurchase and AI_CONTEXT.md "Compras
  // retroativas". No cross-field .refine() here on purpose — a schema with .superRefine()/
  // .refine() can't itself be .partial()'d, which updateCardPurchaseSchema below relies on.
  paidThroughCompetence: z.string().regex(/^\d{4}-\d{2}$/).optional().nullable(),
});
export type CardPurchaseInput = z.infer<typeof cardPurchaseSchema>;

export const updateCardPurchaseSchema = cardPurchaseSchema.partial().extend({ id: z.string().uuid() });

export const refundCardPurchaseSchema = z.object({
  purchaseId: z.string().uuid(),
  refundDate: z.string().min(1, "Data é obrigatória"),
});
export type RefundCardPurchaseInput = z.infer<typeof refundCardPurchaseSchema>;

export const cardPaymentSchema = z.object({
  creditCardId: z.string().uuid(),
  accountId: z.string().uuid(),
  amount: z.number().positive(),
  paymentDate: z.string().min(1),
});
export type CardPaymentInput = z.infer<typeof cardPaymentSchema>;

/** Editing a "Pagar fatura" payment — paying account, amount and date (the card stays the same). */
export const updateCardPaymentSchema = z.object({
  transactionId: z.string().uuid(),
  accountId: z.string().uuid(),
  amount: z.number().positive(),
  paymentDate: z.string().min(1),
});
export type UpdateCardPaymentInput = z.infer<typeof updateCardPaymentSchema>;

export const advancePurchaseInstallmentsSchema = z.object({
  purchaseId: z.string().uuid(),
  count: z.number().int().min(1),
});
export type AdvancePurchaseInstallmentsInput = z.infer<typeof advancePurchaseInstallmentsSchema>;

// "Vigência das parcelas" — every installment of the purchase, in schedule order, with its invoice month.
export const purchaseInstallmentCompetencesSchema = z.object({
  purchaseId: z.string().uuid(),
  items: z
    .array(z.object({ id: z.string().uuid(), competenceMonth: z.string().regex(/^\d{4}-\d{2}$/, "Mês inválido") }))
    .min(1),
});
export type PurchaseInstallmentCompetencesInput = z.infer<typeof purchaseInstallmentCompetencesSchema>;

export const cardCreditSchema = z.object({
  creditCardId: z.string().uuid(),
  amount: z.number().positive("Valor deve ser maior que zero"),
  date: z.string().min(1, "Data é obrigatória"),
  // "YYYY-MM" — the invoice the credit lands on. Defaults (server-side) to the invoice open on
  // `date`; the user can override it, like a purchase's "Mês da 1ª parcela".
  competenceMonth: z.string().regex(/^\d{4}-\d{2}$/, "Fatura inválida").optional(),
  description: z.string().max(500).optional().nullable(),
});
export type CardCreditInput = z.infer<typeof cardCreditSchema>;
