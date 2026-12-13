import { addMoney, subtractMoney, sumMoney } from "@/lib/utils/money";

/**
 * How much of ONE card invoice (a competence month) is paid. `card_payments` has no invoice month
 * of its own, so this is derived with the oldest-competence-first assumption (AI_CONTEXT.md
 * "Fatura — paid / partial indicator"): `paid_before_system` installments of the month count as paid outright; the rest
 * is however much of the credit pool (payments + refunds up to this invoice) is left after covering
 * every non-`paid_before_system` installment billed before this month.
 *
 * Shared by `getCardSummary` (the "Paga" badge on /cards and /accounts) and the "Vigência das
 * parcelas" editor (which locks installments of a paid invoice), so both always agree.
 */
export function computeInvoicePaidAmount(input: {
  monthInstallments: { amount: number; paid_before_system: boolean }[];
  billedNotBeforeSystemBeforeMonth: number;
  creditPoolThroughMonth: number;
}): number {
  const { monthInstallments, billedNotBeforeSystemBeforeMonth, creditPoolThroughMonth } = input;
  const monthPaidBeforeSystemAmount = sumMoney(monthInstallments.filter((i) => i.paid_before_system).map((i) => Number(i.amount)));
  const billedNotBeforeSystemThroughMonth = addMoney(
    sumMoney(monthInstallments.filter((i) => !i.paid_before_system).map((i) => Number(i.amount))),
    billedNotBeforeSystemBeforeMonth
  );
  const monthPaidViaPayments = subtractMoney(
    Math.min(billedNotBeforeSystemThroughMonth, creditPoolThroughMonth),
    Math.min(billedNotBeforeSystemBeforeMonth, creditPoolThroughMonth)
  );
  return sumMoney([monthPaidBeforeSystemAmount, monthPaidViaPayments]);
}

/** The invoice counts as "Paga" (green badge) only when something was billed and nothing is left. */
export function isInvoiceFullyPaid(invoiceAmount: number, paidAmount: number): boolean {
  return invoiceAmount > 0 && paidAmount > 0 && subtractMoney(invoiceAmount, paidAmount) <= 0;
}
