import type { AccountType, CategoryType, DebtSide, DebtKind, TransactionType } from "./database";

/**
 * DTOs — this file is the source of truth (DOC/ARCHITECTURE.md's "DTO Definitions" block mirrors
 * it and must be kept in sync whenever a type here changes). UI components only ever consume
 * these, never raw table rows from `database.ts`.
 */

export type DashboardFilters = {
  periodStart: string;
  periodEnd: string;
  accounts?: string[];
  categories?: string[];
  subcategories?: string[];
  transactionType?: "INCOME" | "EXPENSE";
  /** Clicking the "uncategorized" slice of a chart sets this instead of stuffing a fake id into `categories` — category_id is a uuid column, so it must be filtered with `.is(null)`, never `.in([...])`. */
  uncategorizedOnly?: boolean;
  /**
   * Account-type segmentation for the dashboard's expense breakdown charts only — "liquid" keeps
   * only `transactions` (CASH/BANK), "cards" keeps only `card_installments` (CREDIT_CARD); a plain
   * EXPENSE transaction is never posted against a CREDIT_CARD account (that flow always goes
   * through card_purchases/card_installments), so this cleanly splits fetchPeriodEntries' two
   * source queries instead of needing per-account-id filtering. Not part of the global filter bar —
   * only ever set by the page when building the expense-charts-only filters object.
   */
  source?: "all" | "liquid" | "cards";
  /**
   * Reports only (/reports) — case-insensitive "descrição contém". Matches `transactions.description`,
   * `card_purchases.description`, `card_refunds.description` and, for the projected obligations, the
   * fixed expense's name / debt's agent. Synthetic income without a description of its own
   * ("Compras retroativas", goal yields) is dropped while it's set.
   */
  descriptionSearch?: string;
  /**
   * Reports only — how card purchases count. "competence" (default, same as the dashboard): each
   * installment in its invoice month. "purchase": each purchase once, at its full `amount`, on its
   * `purchase_date` (card refunds then count on `refund_date`).
   */
  cardBasis?: "competence" | "purchase";
};

export type FinancialSummaryDTO = {
  balance: number;
  income: number;
  // `expense` (and therefore `result`) includes the viewed month's UNPAID projected obligations
  // — despesas programadas / INSTALLMENT_PLAN / OVERDUE_BILL not yet paid — the same rule as the
  // "Despesas do mês" card (2026-08-28). A deliberate break from "Money Reality Rules" for the
  // dashboard's expense side; see AI_CONTEXT.md "Despesas do mês (dashboard)".
  expense: number;
  result: number;
  adjustmentAmount: number; // R$ under "Ajuste" in the period — bookkeeping-looseness signal, shown as a badge next to Balanço Mensal (was a % share until 2026-08-28; percentages read poorly on the card)
  retroactiveIncomeAmount: number; // R$ from paid-before-system installments in the period — computed, no UI consumer since 2026-08-28 (badge removed), see AI_CONTEXT.md "Compras retroativas"
  refundAmount: number; // R$ flowing through "Estorno" in the period (both directions, so ~2× a single refund) — computed, no UI consumer since 2026-08-28 (badge removed), see AI_CONTEXT.md "Estorno"
  reservedTotal: number; // Σ current balance of every active Meta (Σ RESERVE − Σ REDEEM + Σ goal_yields). "dinheiro guardado" — shown as a sub-line on the Saldo card. Global figure, not scoped by the account filter (a goal isn't tied to one account). See AI_CONTEXT.md "Metas".
};

// `expense` on the viewed month's bar also includes that month's unpaid projected obligations
// (see FinancialSummaryDTO.expense), so it stays reconciled with the "Despesas por categoria"
// donut. Every other month in the 15-month window is actuals-only.
// `reserved` = net Σ RESERVE − Σ REDEEM (Meta aporte/resgate) dated in that month — a monthly
// FLOW, same unit as income/expense, so it renders as a third bar. Not cumulative (the running
// total lives in /goals' own accumulation chart). See AI_CONTEXT.md "Metas".
export type MonthlyEvolutionDTO = { month: string; income: number; expense: number; reserved: number };

/**
 * "Despesas de {mês}" dashboard card (getCurrentMonthObligations) — the viewed month's spending,
 * split into what's already settled and what still has to be paid. Follows the dashboard's period
 * filter (`month`, defaults to today's real month); `getDebts().paidThisMonth` stays today-anchored.
 *
 * `total` = `paidTotal + remainingTotal` = "despesas realizadas do mês + o que falta pagar".
 * Since 2026-08-28 the DESPESAS summary card also folds in the month's unpaid despesas
 * programadas / dívidas programadas, so `total` now reconciles exactly with DESPESAS (both are
 * real EXPENSE by competence + the same unpaid projections). Card spend is by COMPETENCE like
 * every other analytic — each card's
 * unpaid slice of this month's invoice (`currentMonthInvoice - currentMonthPaidAmount`) is one
 * "Fatura {cartão}" item; the paid slice is folded into `paidTotal`. See AI_CONTEXT.md
 * "Despesas do mês (dashboard)". All sums computed in the service (Chart Rules — no reduce()
 * in components).
 */
export type MonthObligationItemDTO = {
  id: string; // source row id (card account id / fixed expense id / debt id) — keys the donut slice and matches the source object for its payment dialog
  kind: "CARD" | "FIXED_EXPENSE" | "DEBT";
  description: string; // "Fatura Banco do Brasil" / fixed expense name / debt agent
  amount: number;
  dueDay?: number; // day-of-month due (card.dueDay / fixedExpense.dueDay / debt.dueDay); absent for OVERDUE_BILL → the UI shows a fixed "Atrasada" badge
  overdueInstallments?: number; // INSTALLMENT_PLAN only, set when > 0 — competences before the viewed month still unpaid
  openAmount?: number; // INSTALLMENT_PLAN only, with overdueInstallments — (overdue + this month) × monthlyAmount, capped at remainingBalance. Informational; `amount` stays this month's installment
};

export type MonthObligationsDTO = {
  month: string; // "YYYY-MM" — the viewed month this reflects (dashboard period filter; today's month by default)
  items: MonthObligationItemDTO[]; // unpaid only, sorted by amount desc — each is one donut slice and one actionable list row
  paidTotal: number; // Σ EXPENSE transactions dated this month + Σ each card's currentMonthPaidAmount — the "Pago" slice (donut only, not the list)
  remainingTotal: number; // sum of items[].amount
  total: number; // paidTotal + remainingTotal — shown big in the donut centre
};

export type CategoryDistributionDTO = {
  categoryId: string; // a category id, "uncategorized", or "others" for the grouped slice
  categoryName: string;
  total: number;
  color: string;
  icon: string | null;
  /**
   * Set only on the synthetic "Outras N categorias" slice (more than 10 categories with a value): the ids it
   * groups. Clicking it filters by all of them. Never contains "uncategorized" — "Sem categoria"
   * always keeps its own slice, since the filter can't combine it with real categories.
   */
  groupedCategoryIds?: string[];
};

export type TransactionViewDTO = {
  id: string;
  date: string;
  description: string;
  type: TransactionType;
  categoryId: string | null;
  category: string;
  subcategoryId: string | null;
  subcategory: string;
  accountId: string | null;
  account: string;
  accountType: AccountType | null;
  amount: number;
  source: "transaction" | "installment" | "credit"; // "credit" = a card_refunds row (Transações only) — read-only, deletable when standalone
  purchaseId?: string; // on a "credit", set = full purchase refund (not deletable). On an "installment" — the category/subcategory live on card_purchases, not the installment row, so edits must target this id
  paidBeforeSystem?: boolean; // set only when source === "installment" — backfilled/retroactive purchase installment already paid outside the system, see AI_CONTEXT.md "Compras retroativas"
  /** Set only for a multi-installment card row — "parcela N/total", numbered over all the purchase's installments by competence. */
  installmentNumber?: number;
  totalInstallments?: number;
  originAccountId?: string | null; // set only when source === "transaction" — accountId/account above merge origin+destination for display; full edit (TransactionFormDialog edit mode) needs both sides distinguished
  destinationAccountId?: string | null; // set only when source === "transaction"
  destinationAccount?: string; // set only when the row has BOTH sides (TRANSFER, CREDIT_CARD_PAYMENT) — `account` is then the origin, this the destination, shown stacked in the Conta column
  destinationAccountType?: AccountType | null; // paired with destinationAccount
};

export type ReservoirDTO = {
  id: string; name: string; balance: number; categoryId: string | null; categoryName: string | null
  defaultPercentage?: number; defaultDestinationAccountId?: string
};

export type ReservoirTransactionDTO = {
  id: string;
  reservoirId: string;
  date: string;
  description: string | null;
  amount: number;
  grossAmount?: number;
  percentage?: number;
  linkedTransactionId?: string;
  linkedCardPurchaseId?: string;
};

/**
 * Metas — "Goals" (route/table/service names `goal*`, UI label "Metas"). Mirror-image of the
 * Reservoir feature: money the user already has and is actively setting aside toward an
 * objective. currentBalance = Σ RESERVE − Σ REDEEM + Σ goal_yields (never a stored column).
 * Schedule figures follow the INSTALLMENT_PLAN pattern (migration 0032), always today-anchored.
 * See AI_CONTEXT.md "Metas".
 */
export type GoalStatus = "REACHED" | "AHEAD" | "ON_TRACK" | "BEHIND" | "NO_SCHEDULE";

export type GoalDTO = {
  id: string;
  name: string;
  goalTarget: number;
  currentBalance: number; // Σ RESERVE − Σ REDEEM + Σ goal_yields
  contributedTotal: number; // Σ RESERVE
  withdrawnTotal: number; // Σ REDEEM
  yieldTotal: number; // Σ goal_yields
  progressPercent: number; // min(100, currentBalance / goalTarget * 100)
  startCompetence: string; // "YYYY-MM"
  anchorDate: string; // "YYYY-MM-DD" — current schedule leg start (= startCompetence, or a rebase date)
  endDate?: string; // "YYYY-MM"
  monthlyContribution?: number; // planned monthly aporte; absent ⇒ NO_SCHEDULE (just a progress tracker)
  status: GoalStatus;
  scheduleOffsetMonths?: number; // signed months ahead(+)/behind(−); only when monthlyContribution is set and status !== REACHED
  expectedByNow?: number; // anchorBalance + monthlyContribution × months elapsed since anchor, capped at goalTarget; only when monthlyContribution is set
  projectedCompletionMonth?: string; // "YYYY-MM" — ceil((goalTarget − currentBalance) / monthlyContribution) months out; only when monthlyContribution is set and not reached
};

export type GoalEntryDTO = {
  id: string;
  kind: "RESERVE" | "REDEEM" | "YIELD";
  date: string;
  description: string | null;
  amount: number; // always positive — `kind` carries the direction
  accountId?: string; // RESERVE/REDEEM only
  accountName?: string; // RESERVE/REDEEM only
  withdrawalReason?: "COMPLETED" | "EARLY"; // REDEEM only — derived from the linked system category
};

export type GoalsOverviewDTO = {
  goals: {
    id: string;
    name: string;
    goalTarget: number;
    currentBalance: number;
    progressPercent: number;
    status: GoalStatus;
    scheduleOffsetMonths?: number;
  }[];
};

/** Total held across all goals at each of the last 13 month-ends (cumulative — a stock) + the
 * sum of every goal's target. Feeds the accumulation chart on /goals. */
export type GoalAccumulationDTO = {
  points: { month: string; total: number }[];
  targetTotal: number;
};

export type DebtDTO = {
  id: string;
  side: DebtSide;
  agent: string;
  kind: DebtKind; // PERSONAL nunca afeta o dashboard; OVERDUE_BILL/INSTALLMENT_PLAN sempre contam em "Dívidas em aberto" — ver AI_CONTEXT.md "Dívidas — subtipos"
  originalAmount: number;
  remainingBalance: number;
  active: boolean;
  defaultCategoryId?: string; // pré-preenche (sobrescrevível) a categoria de um pagamento registrado contra a dívida
  monthlyAmount?: number; // só INSTALLMENT_PLAN — valor combinado a pagar por mês
  dueDay?: number; // só INSTALLMENT_PLAN — dia de vencimento mensal, 1-28
  startCompetence?: string; // só INSTALLMENT_PLAN — "YYYY-MM", mês a partir do qual o parcelamento conta
  paidThroughCompetence?: string; // só INSTALLMENT_PLAN — "YYYY-MM", última competência coberta pelos pagamentos (alocação mais-antigo-primeiro, mesma heurística de fatura de cartão); ausente quando nada foi pago
  scheduleOffset?: number; // só INSTALLMENT_PLAN — meses com sinal: > 0 adiantado, < 0 atrasado, 0 em dia
  paidThisMonth?: boolean; // só INSTALLMENT_PLAN — pagamento datado no mês corrente. Sinal secundário: startCompetence/paidThroughCompetence/scheduleOffset é o que a UI usa agora
};

export type DebtTransactionDTO = {
  id: string;
  debtId: string;
  date: string;
  description: string | null;
  amount: number;
  linkedTransactionId?: string;
  categoryId?: string; // set only when linkedTransactionId is — the linked transaction's own category
};

export type CardPurchaseDTO = {
  id: string;
  creditCardId: string;
  description: string;
  totalAmount: number;
  installmentsCount: number;
  purchaseDate: string;
  firstCompetenceMonth: string; // "YYYY-MM" — the earliest installment's actual competence, for pre-filling an edit
  categoryId: string | null;
  categoryName: string | null;
  subcategoryId: string | null;
  subcategoryName: string | null;
  paidThroughCompetence?: string; // "YYYY-MM" — set for a backfilled/retroactive purchase; every generated installment with competence <= this month is flagged card_installments.paid_before_system, see AI_CONTEXT.md "Compras retroativas"
  refundedAt?: string; // set when a card_refunds row exists for this purchase — full refund only, see AI_CONTEXT.md "Estorno"
  remainingUnbilledAmount: number; // sum of this purchase's not-yet-billed installments (competence past the currently open invoice) — 0 when nothing is left
  remainingInstallmentsCount: number; // how many not-yet-billed installments remain — the max for "Antecipar parcelas"' count input
};

export type CardSummaryDTO = {
  accountId: string;
  creditLimit: number | null;
  usedThroughCurrentMonth: number; // = getCardBalanceThroughMonth(cardId, todayMonth) — installments due through TODAY's real month minus payments, floored at 0. Drives the "Pagar fatura" suggested amount; always today-anchored, independent of the page's month filter.
  currentMonthInvoice: number; // sum of card_installments.amount where competence falls in the page's VIEWED month (the month filter), not necessarily today's month
  currentMonthPaidAmount: number; // how much of currentMonthInvoice is already covered — derived (card_payments has no month of its own), oldest-competence-first, see cards.service.ts#getCardSummary. Includes card_refunds credited through the viewed month (a refund pays down the invoice like a payment). Always 0 <= this <= currentMonthInvoice.
  overdueAmount: number; // = usedThroughCurrentMonth - (today's month invoice), floored at 0 — unpaid balance from prior months, always today-anchored
  totalCommitted: number; // = getCardTotalCommitted — ALL installments ever generated (incl. future not-yet-due) minus all payments AND refunds, floored at 0. The correct "used against the limit" figure.
  creditBalance: number; // "saldo a favor" — payments + refunds beyond everything ever billed (excl. paid_before_system), >= 0. Non-zero only when an estorno/overpayment left the card in credit; consumed automatically by future invoices (via the oldest-first allocation in currentMonthPaidAmount). Card-only — never withdrawable, never touches account balances.
  openInvoiceMonth: string; // "YYYY-MM" — the competence month a purchase made TODAY would land in (via calculateInstallmentCompetences + the card's closing_day/due_day), i.e. whichever invoice is still accumulating charges right now. Always today-anchored, independent of the page's month filter — same convention as usedThroughCurrentMonth/overdueAmount.
  openInvoiceAmount: number; // sum of card_installments.amount for openInvoiceMonth — does NOT exclude paid_before_system, same historical-fact convention as currentMonthInvoice
};

/** getCardMonthlyEvolution — 6 months before through 6 months after the viewed reference month
 * (13 months total), by card_installments.competence (never purchase_date). `total` is the
 * historical billed total for that month (like CardSummaryDTO.currentMonthInvoice — doesn't
 * exclude paid_before_system installments). `paid`/`unpaid` split that same `total` into the
 * portion already covered and the portion still owed, using the same oldest-competence-first
 * payment allocation as CardSummaryDTO.currentMonthPaidAmount (paid_before_system installments
 * count as paid outright) — the chart stacks them green/red when no category filter is active.
 * Only meaningful with no category filter (payments aren't attributable to a category); when
 * `categoryIds` is passed both are 0 and the chart stacks `byCategory` instead. `byCategory`
 * breaks the same total down per category present in that month's category-filtered purchases.
 * See AI_CONTEXT.md "Credit Card Purchases". */
export type CardMonthlyEvolutionDTO = {
  month: string;
  total: number;
  paid: number;
  unpaid: number;
  byCategory: { categoryId: string; categoryName: string; color: string; amount: number }[];
};

/** cards.service#getCardCredits — a card_refunds row shown (in green) on the invoice of the
 * competence open at its date. Covers both a standalone credit ("Lançar crédito", purchaseId
 * absent, deletable) and a full purchase refund (purchaseId set). See AI_CONTEXT.md "Crédito no Cartão". */
export type CardCreditDTO = {
  id: string;
  date: string;
  competenceMonth: string; // "YYYY-MM"
  amount: number; // always positive
  description: string;
  categoryName: string;
  purchaseId?: string;
};

export type CardInstallmentDTO = {
  id: string;
  purchaseId: string;
  installmentNumber: number;
  totalInstallments: number;
  amount: number;
  competenceMonth: string;
  description: string;
  purchaseDate: string; // the purchase's real date (not competence) — drives display ordering and the "dd/mm/yyyy - descrição" list line
  paidBeforeSystem: boolean; // backfilled/retroactive purchase installment already paid outside the system — excluded from the card's outstanding/committed balance, see AI_CONTEXT.md "Compras retroativas"
};

/** One row of the "Vigência das parcelas" editor — a purchase's full schedule (getPurchaseInstallmentSchedule). */
export type PurchaseInstallmentScheduleDTO = {
  id: string;
  number: number; // position ordered by competence (ties by id) — same derivation as installmentNumber
  amount: number;
  competenceMonth: string; // "YYYY-MM"
  paidBeforeSystem: boolean; // locked in the editor
  invoicePaid: boolean; // its invoice (competence month) is fully paid — "Paga" badge, locked in the editor
};

/** getPurchaseInstallmentSchedule result — the schedule plus what the editor needs to mark rows. */
export type PurchaseInstallmentScheduleResultDTO = {
  installments: PurchaseInstallmentScheduleDTO[];
  openInvoiceMonth: string; // "YYYY-MM" — "fatura atual", the invoice a purchase made today lands in
  paidInvoiceMonths: string[]; // "YYYY-MM" of every fully paid invoice of the card — no installment may move into one
};

export type BudgetDTO = {
  id: string;
  categoryId: string;
  categoryName: string;
  subcategoryId?: string;
  subcategoryName?: string;
  plannedAmount: number;
  actualAmount: number;
  status: "OK" | "EXCEEDED";
  startCompetence: string; // "YYYY-MM" — first month this row (this amount) is in effect
  endCompetence?: string; // "YYYY-MM" — last month; absent = open-ended (migration 0045)
};

export type FixedExpenseDTO = {
  id: string;
  name: string;
  categoryId: string;
  categoryName: string;
  subcategoryId?: string;
  subcategoryName?: string;
  plannedAmount: number;
  dueDay: number;
  defaultAccountId?: string;
  startCompetence: string; // "YYYY-MM" — obrigatório; mês a partir do qual a despesa passa a existir/contar no orçamento
  endCompetence?: string; // "YYYY-MM" — opcional; ausente = ainda vigente. Ver AI_CONTEXT.md "Despesas Programadas — janela de competência"
  actualAmount: number;
  projectedAmount: number;
  isPaidThisMonth: boolean; // a linked transaction/installment exists this month — true also when the month is exempt (isExemptThisMonth)
  paidDate?: string; // set only when isPaidThisMonth — date of the linked transaction/card purchase that paid it this month
  isExemptThisMonth: boolean; // migration 0043 — the month was settled by a zero-amount `is_exempt` transaction ("Isento este mês"), not a payment
  exemptReason?: string; // set only when isExemptThisMonth — the exempt transaction's description (the reason, or the default "Isento — {nome}")
  status: "OK" | "EXCEEDED";
};

/**
 * Receitas Recorrentes (migration 0038) — the mirror of FixedExpenseDTO for predictable income.
 * A template + a per-month "já recebi?" checklist row on /budgets; `registerReceipt` turns it
 * into a real INCOME transaction. It is NEVER projected into analytics (unlike unpaid fixed
 * expenses / obligations) — the predictable amount only becomes a number once actually received.
 * See AI_CONTEXT.md "Receitas Recorrentes".
 */
export type RecurringIncomeDTO = {
  id: string;
  name: string;
  plannedAmount: number; // recurring_incomes.amount
  dayOfMonth: number; // 1-28
  defaultAccountId?: string;
  categoryId?: string;
  categoryName?: string;
  startCompetence: string; // "YYYY-MM"
  endCompetence?: string; // "YYYY-MM", absent = still active
  receivedThisMonth: boolean; // a linked INCOME transaction is dated in the queried month
  receivedAmount: number; // Σ linked transactions in the month (0 when not received)
  receivedDate?: string; // set only when receivedThisMonth — for the "já recebi" summary text
};

// Tree-shaped, grouped read used by /budgets and the dashboard panel (AI_CONTEXT.md "Budgets").
// A category's `budget` is null whenever there's no active row for it this month — this is never
// a computed stand-in (e.g. "sum of subcategories"): an implicit total would create false alerts,
// since a category's actualAmount already covers every subcategory under it, tracked or not. When
// `budget` is null, the UI shows no category-level number at all — see budget-tree.tsx.
export type BudgetTreeSubcategoryDTO = {
  budgetId: string;
  subcategoryId: string;
  subcategoryName: string;
  plannedAmount: number;
  actualAmount: number;
  status: "OK" | "EXCEEDED";
  startCompetence: string; // "YYYY-MM" — since when this amount is in effect
  fixedExpenses: FixedExpenseDTO[];
};

export type BudgetTreeCategoryDTO = {
  categoryId: string;
  categoryName: string;
  icon: string | null;
  budget: { id: string; plannedAmount: number; actualAmount: number; status: "OK" | "EXCEEDED"; startCompetence: string } | null;
  subcategories: BudgetTreeSubcategoryDTO[]; // always real rows in effect in the month
  directFixedExpenses: FixedExpenseDTO[]; // only when budget !== null — nested under the category's own row
  /** Fixed expenses with no budget row of their own level in effect this month (category or
   * subcategory) — still listed, so they never vanish from /budgets (audit B6). */
  unbudgetedFixedExpenses: FixedExpenseDTO[];
};

// Past months are read-only; the current month and later ones are plannable — see
// getBudgetMonthWindow (budgets.service.ts) and AI_CONTEXT.md "Budgets".
export type BudgetMonthWindowDTO = {
  currentMonth: string;
  hasCurrentMonthBudget: boolean;
};

/* Additional DTOs — needed by Accounts/Categories/Cards screens, not
   explicitly enumerated in ARCHITECTURE.md's DTO list but following the
   same "service returns DTO, never a raw row" rule. */

export type AccountDTO = {
  id: string;
  type: AccountType;
  name: string;
  color: string | null;
  active: boolean;
  institutionId: string | null;
  institutionName: string | null;
  institutionColor: string | null;
  balance: number;
  // type-specific extension fields, present only for the matching type
  initialBalance?: number; // CASH, BANK
  overdraftLimit?: number; // BANK
  closingDay?: number; // CREDIT_CARD
  dueDay?: number; // CREDIT_CARD
  creditLimit?: number | null; // CREDIT_CARD — required and always > 0 (migration 0008); null only for non-CREDIT_CARD accounts. Only a purchase pushing past this limit is soft-enforced (UI warning, never blocks) — the limit's presence itself is not optional.
};

export type FinancialInstitutionDTO = { id: string; name: string; color: string | null };

export type CategoryDTO = {
  id: string;
  name: string;
  type: CategoryType;
  color: string;
  icon: string | null;
  isSystem: boolean;
  isDefault: boolean;
  active: boolean;
  subcategories: SubcategoryDTO[];
};

export type SubcategoryDTO = { id: string; categoryId: string; name: string; active: boolean };

export type ProfileDTO = {
  name: string | null; email: string | null; phone: string | null; onboardingCompleted: boolean
  preferences: { navOrder?: string[] }   // profiles.preferences (0047) — interface preferences, lenient-parsed
};

export type CategoryUsageDTO = {
  count: number;
  preview: TransactionViewDTO[];
  budgetsCount: number;
  fixedExpensesCount: number;
  reservoirsCount: number;
  debtsCount: number;
};

/**
 * Onboarding / Settings "Importar categorias padrão" tree picker. Always lists the FULL
 * `is_default` catalog (not just what's missing) so the user always sees the whole starter pack;
 * `alreadyImported` items render checked+disabled in the UI (can't be deselected) while still
 * being visible, and `userCategoryId` lets a still-missing subcategory be attached to the user's
 * existing category copy instead of creating a duplicate. See AI_CONTEXT.md "Onboarding".
 */
export type CategoryImportOptionDTO = {
  id: string; // is_default category id — the value submitted when NOT already imported
  name: string;
  type: CategoryType;
  color: string;
  icon: string | null;
  alreadyImported: boolean;
  userCategoryId: string | null; // set when alreadyImported — the user's own copy of this category
  subcategories: {
    id: string; // is_default subcategory id — the value submitted when NOT already imported
    name: string;
    alreadyImported: boolean;
  }[];
};

/** Saved report (/reports, migration 0042) — only the filter definition; every figure is recomputed on open. */
export type ReportPeriodPreset = "month" | "lastMonth" | "last3" | "last6" | "last12" | "year" | "lastYear" | "all" | "custom";
export type ReportDTO = {
  id: string;
  name: string;
  periodPreset: ReportPeriodPreset;
  periodStart?: string;          // "YYYY-MM-DD", only for "custom" with a fixed start
  periodEnd?: string;            // "YYYY-MM-DD", only for "custom" with a fixed end
  periodStartToday: boolean;     // "custom" starting "hoje" — re-resolved on every open (0044)
  periodEndToday: boolean;       // "custom" ending "hoje" — re-resolved on every open (0044)
  cardBasis: "competence" | "purchase";
  includeProjections: boolean;
  categoryIds: string[];
  subcategoryIds: string[];
  accountIds: string[];
  descriptionSearch?: string;
};
/** Reports only — the not-yet-realized slice of the period (future-dated entries + unpaid projections). Already inside FinancialSummaryDTO's totals. */
export type FutureSummaryDTO = { income: number; expense: number; result: number; count: number };
export type ReportGranularity = "month" | "quarter" | "year";
/**
 * One bar of a report chart. `month` is the display label of the bucket ("Nov/26", "T4/26",
 * "2026") — named `month` so it plugs straight into MonthlyChart. `cumulative` = running total of
 * `result` ("quanto já ganhei/perdi até aqui").
 */
export type ReportChartPointDTO = { month: string; income: number; expense: number; reserved: number; result: number; cumulative: number };
/** Report chart series per granularity, empty leading/trailing months trimmed. `monthCount` = months after trimming. */
export type ReportChartSeriesDTO = {
  month: ReportChartPointDTO[];
  quarter: ReportChartPointDTO[];
  year: ReportChartPointDTO[];
  monthCount: number;
  defaultGranularity: ReportGranularity;
};

