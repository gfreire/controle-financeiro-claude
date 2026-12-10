/**
 * Calendar-date helpers. Every date in this module is a plain "YYYY-MM-DD"
 * string handled in UTC internally so day-of-month math never shifts a day
 * because of the local timezone offset.
 */

const MONTH_LABELS_PT = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];
const MONTH_LABELS_SHORT_PT = [
  "Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez",
];

// Accepts "YYYY-MM-DD" or a bare month key "YYYY-MM" (read as the 1st). Callers pass both: e.g.
// the dashboard's "Despesas de {mês}" card hands PayFixedExpenseDialog "YYYY-MM" while /budgets
// hands it "YYYY-MM-01" — without the default, startOfMonth("2026-12") was an Invalid Date and
// toISOString() threw.
function toUtcDate(isoDate: string): Date {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day ?? 1));
}

function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function daysInMonth(year: number, monthIndex0: number): number {
  return new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();
}

export function addMonthsToIsoDate(isoDate: string, months: number): string {
  const date = toUtcDate(isoDate);
  const day = date.getUTCDate();
  const targetMonthIndex = date.getUTCMonth() + months;
  const targetYear = date.getUTCFullYear() + Math.floor(targetMonthIndex / 12);
  const normalizedMonthIndex = ((targetMonthIndex % 12) + 12) % 12;
  const clampedDay = Math.min(day, daysInMonth(targetYear, normalizedMonthIndex));
  return toIsoDate(new Date(Date.UTC(targetYear, normalizedMonthIndex, clampedDay)));
}

export function startOfMonth(isoDate: string): string {
  const date = toUtcDate(isoDate);
  return toIsoDate(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)));
}

export function endOfMonth(isoDate: string): string {
  const date = toUtcDate(isoDate);
  const last = daysInMonth(date.getUTCFullYear(), date.getUTCMonth());
  return toIsoDate(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), last)));
}

export function monthKey(isoDate: string): string {
  return isoDate.slice(0, 7); // "YYYY-MM"
}

/**
 * Whole calendar months from `fromMonthKey` to `toMonthKey` (either "YYYY-MM" or a longer ISO
 * date — only the month part is read). Positive when `to` is later, negative when earlier, 0 for
 * the same month. Pure — used for INSTALLMENT_PLAN schedule math (adiantado/atrasado).
 */
export function monthsBetween(fromMonthKey: string, toMonthKey: string): number {
  const [fy, fm] = fromMonthKey.slice(0, 7).split("-").map(Number);
  const [ty, tm] = toMonthKey.slice(0, 7).split("-").map(Number);
  return (ty - fy) * 12 + (tm - fm);
}

export function formatDate(isoDate: string): string {
  const date = toUtcDate(isoDate);
  return `${String(date.getUTCDate()).padStart(2, "0")}/${String(date.getUTCMonth() + 1).padStart(2, "0")}/${date.getUTCFullYear()}`;
}

export function formatMonthLabel(monthKeyOrDate: string, short = false): string {
  const [year, month] = monthKeyOrDate.slice(0, 7).split("-").map(Number);
  const labels = short ? MONTH_LABELS_SHORT_PT : MONTH_LABELS_PT;
  return `${labels[month - 1]}/${year}`;
}

/**
 * "Today" is always the calendar day in Brazil (America/Sao_Paulo), never UTC. `toISOString()`
 * is UTC, so from 21:00 to 23:59 in Brazil (GMT-3) it already reported tomorrow — every form's
 * default date and every "current month" was a day/month ahead at night. A fixed zone (not the
 * runtime's local one) keeps the server (UTC on Vercel) and the browser in agreement, so a server
 * render and its hydration never disagree. The app's users are all in Brazil.
 */
export const APP_TIME_ZONE = "America/Sao_Paulo";

const todayFormatter = new Intl.DateTimeFormat("en-CA", { timeZone: APP_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });

export function todayIso(): string {
  return todayFormatter.format(new Date()); // en-CA formats as "YYYY-MM-DD"
}

/**
 * Days from `todayIsoDate` until `dueDay` (1-28) falls in the SAME calendar month as today —
 * negative when it already passed this month (overdue), 0 today, positive when still ahead.
 * Used to flag fixed expenses due soon/overdue on the dashboard, independent of the month a
 * filter might be viewing (this is always anchored to today, same convention as
 * CardSummaryDTO.usedThroughCurrentMonth/openInvoiceMonth).
 */
export function daysUntilDueThisMonth(dueDay: number, todayIsoDate: string): number {
  const today = toUtcDate(todayIsoDate);
  const due = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), dueDay));
  return Math.round((due.getTime() - today.getTime()) / 86_400_000);
}

/**
 * Central rule (see AI_CONTEXT.md "Credit Card Purchases"): analytics use
 * installment competence, never purchase_date. Two steps decide the
 * competence month, both driven by how closing_day and due_day relate to
 * each other — not just closing_day alone (fixed 2026-08-23, see AI_CONTEXT.md
 * "Competência quando due_day <= closing_day"):
 *
 * 1. Which billing cycle the purchase falls into: a purchase after
 *    closing_day rolls into the cycle that closes the FOLLOWING month
 *    (`pushedToNextMonth`).
 * 2. Which calendar month that cycle's invoice is actually due in: when
 *    due_day > closing_day, the due date falls in the same month the cycle
 *    closes (e.g. closes the 5th, due the 15th — a short, same-month gap).
 *    When due_day <= closing_day, the due date can only be chronologically
 *    after closing by falling in the NEXT month (e.g. closes the 28th, due
 *    the 10th — necessarily the 10th of the following month, not the same
 *    month's 10th, which would be BEFORE the close). `dueMonthOffset`
 *    captures this second shift, which the closing-day-only version of this
 *    function used to miss entirely.
 */
export function calculateInstallmentCompetences(
  purchaseDate: string,
  closingDay: number,
  dueDay: number,
  installmentsCount: number
): string[] {
  const purchase = toUtcDate(purchaseDate);
  const pushedToNextMonth = purchase.getUTCDate() > closingDay ? 1 : 0;
  const dueMonthOffset = dueDay <= closingDay ? 1 : 0;
  const anchor = new Date(Date.UTC(purchase.getUTCFullYear(), purchase.getUTCMonth() + pushedToNextMonth + dueMonthOffset, 1));
  return generateMonthlyCompetences(anchor, dueDay, installmentsCount);
}

/**
 * Same generation as `calculateInstallmentCompetences`, but anchored directly on a user-picked
 * "YYYY-MM" first-installment month instead of deriving it from purchase_date/closing_day — lets
 * the purchase form default to the current month and be overridden when the automatic guess is
 * wrong (e.g. the user isn't sure of the exact closing date).
 */
export function calculateInstallmentCompetencesFromAnchorMonth(
  anchorMonth: string,
  dueDay: number,
  installmentsCount: number
): string[] {
  const [year, month] = anchorMonth.slice(0, 7).split("-").map(Number);
  const anchor = new Date(Date.UTC(year, month - 1, 1));
  return generateMonthlyCompetences(anchor, dueDay, installmentsCount);
}

function generateMonthlyCompetences(anchor: Date, dueDay: number, installmentsCount: number): string[] {
  return Array.from({ length: installmentsCount }, (_, index) => {
    const targetMonthIndex = anchor.getUTCMonth() + index;
    const targetYear = anchor.getUTCFullYear() + Math.floor(targetMonthIndex / 12);
    const normalizedMonthIndex = ((targetMonthIndex % 12) + 12) % 12;
    const day = Math.min(dueDay, daysInMonth(targetYear, normalizedMonthIndex));
    return toIsoDate(new Date(Date.UTC(targetYear, normalizedMonthIndex, day)));
  });
}

export type DashboardPeriodPreset =
  | "month"
  | "lastMonth"
  | "last3"
  | "last6"
  | "last12"
  | "year"
  | "lastYear"
  | "all"
  | "custom";

/**
 * Resolves a relative period preset (used by saved reports, /reports) against today. "lastN"
 * always includes the current month (last3 = this month + the 2 before). "year"/"lastYear" are
 * calendar years — Jan 1st to Dec 31st even while the year is still running, so future card
 * installments of the year show up. "all" and "custom" can't be resolved from the preset alone
 * (the caller supplies bounds) and fall back to the current month here.
 */
export function resolvePeriodPreset(
  preset: DashboardPeriodPreset,
  referenceIso: string = todayIso()
): { periodStart: string; periodEnd: string } {
  const monthStart = startOfMonth(referenceIso);
  const year = Number(referenceIso.slice(0, 4));
  switch (preset) {
    case "lastMonth": {
      const prev = addMonthsToIsoDate(monthStart, -1);
      return { periodStart: startOfMonth(prev), periodEnd: endOfMonth(prev) };
    }
    case "last3":
      return { periodStart: startOfMonth(addMonthsToIsoDate(monthStart, -2)), periodEnd: endOfMonth(referenceIso) };
    case "last6":
      return { periodStart: startOfMonth(addMonthsToIsoDate(monthStart, -5)), periodEnd: endOfMonth(referenceIso) };
    case "last12":
      return { periodStart: startOfMonth(addMonthsToIsoDate(monthStart, -11)), periodEnd: endOfMonth(referenceIso) };
    case "year":
      return { periodStart: `${year}-01-01`, periodEnd: `${year}-12-31` };
    case "lastYear":
      return { periodStart: `${year - 1}-01-01`, periodEnd: `${year - 1}-12-31` };
    default:
      return { periodStart: monthStart, periodEnd: endOfMonth(referenceIso) };
  }
}
