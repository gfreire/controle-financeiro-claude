/**
 * Raw table row shapes, matching DOC/schema.sql exactly. Services translate
 * these into the DTOs in `dto.ts` — UI components never see these directly.
 */

export type AccountType = "CASH" | "BANK" | "CREDIT_CARD";
export type CategoryType = "INCOME" | "EXPENSE";
// RESERVE/REDEEM (migration 0034) — aporte/resgate de uma Meta. Só mexem em saldo de conta,
// nunca contam como INCOME/EXPENSE (as queries de analytics restringem type). Ver AI_CONTEXT.md "Metas".
export type TransactionType = "INCOME" | "EXPENSE" | "TRANSFER" | "CREDIT_CARD_PAYMENT" | "RESERVE" | "REDEEM";
export type DebtSide = "PAYABLE" | "RECEIVABLE";
export type DebtKind = "PERSONAL" | "OVERDUE_BILL" | "INSTALLMENT_PLAN";

export interface ProfileRow {
  user_id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  created_at: string;
}

export interface FinancialInstitutionRow {
  id: string;
  name: string;
  color: string | null;
  created_at: string;
}

export interface AccountRow {
  id: string;
  user_id: string;
  type: AccountType;
  name: string;
  institution_id: string | null;
  color: string | null;
  active: boolean;
  created_at: string;
}

export interface CashAccountRow {
  account_id: string;
  initial_balance: number;
}

export interface BankAccountRow {
  account_id: string;
  initial_balance: number;
  overdraft_limit: number;
}

export interface CreditCardRow {
  account_id: string;
  closing_day: number;
  due_day: number;
  credit_limit: number | null;
}

export interface CategoryRow {
  id: string;
  user_id: string | null;
  name: string;
  type: CategoryType;
  color: string;
  icon: string | null;
  is_system: boolean;
  is_default: boolean;
  active: boolean;
  created_at: string;
}

export interface SubcategoryRow {
  id: string;
  user_id: string | null;
  category_id: string;
  name: string;
  active: boolean;
  created_at: string;
}

export interface FixedExpenseRow {
  id: string;
  user_id: string;
  name: string;
  amount: number; // migration 0023 — cache of the LATEST value only; per-month value lives in fixed_expense_amount_history
  category_id: string | null;
  subcategory_id: string | null;
  default_account_id: string | null;
  due_day: number;
  start_competence: string;
  end_competence: string | null;
  active: boolean;
  created_at: string;
}

// migration 0023 — the real per-month value of a fixed expense. `fixed_expenses.amount` is
// only a cache of the newest row here. getFixedExpenses(month) resolves the row with the
// most recent effective_from <= month. See AI_CONTEXT.md "Despesas Programadas — histórico de valor".
export interface FixedExpenseAmountHistoryRow {
  id: string;
  fixed_expense_id: string;
  amount: number;
  effective_from: string; // first day of the month this value takes effect (inclusive)
  created_at: string;
}

export interface TransactionRow {
  id: string;
  user_id: string;
  type: TransactionType;
  origin_account_id: string | null;
  destination_account_id: string | null;
  amount: number;
  date: string;
  description: string | null;
  category_id: string | null;
  subcategory_id: string | null;
  is_reservoir: boolean;
  fixed_expense_id: string | null;
  goal_id: string | null; // migration 0035 — set only on RESERVE/REDEEM
  refund_of_transaction_id: string | null; // migration 0019 — traceability only, ON DELETE SET NULL; set on the INCOME row created by refundTransaction
  recurring_income_id: string | null; // migration 0038 — set on the INCOME row created by registerReceipt; ON DELETE SET NULL
  is_exempt: boolean; // migration 0043 — "Isento este mês": a zero-amount EXPENSE linked to a fixed expense; the ONLY row allowed amount = 0
  created_at: string;
}

// migration 0038 — a template + monthly checklist for predictable income (salary, allowance).
// Never a synthetic analytics entry; only the real INCOME transactions it spawns (linked via
// transactions.recurring_income_id) count. Mirror of FixedExpenseRow. See AI_CONTEXT.md
// "Receitas Programadas".
export interface RecurringIncomeRow {
  id: string;
  user_id: string;
  name: string;
  amount: number; // cache of the current value — no per-month history in v1 (the real per-month value lives in the spawned transaction)
  day_of_month: number; // 1-28
  default_account_id: string | null; // ON DELETE SET NULL — pure convenience default
  category_id: string | null; // ON DELETE SET NULL — see the 0038 migration comment (not RESTRICT, unlike fixed_expenses)
  start_competence: string;
  end_competence: string | null;
  active: boolean;
  created_at: string;
}

export interface GoalRow {
  id: string;
  user_id: string;
  name: string;
  goal_target: number;
  start_competence: string; // "YYYY-MM-DD" (first of month)
  end_date: string | null; // "YYYY-MM-DD" (first of month) or null
  monthly_contribution: number | null;
  anchor_date: string; // "YYYY-MM-DD" — schedule leg start; = start_competence, or rebase date
  created_at: string;
}

export interface GoalYieldRow {
  id: string;
  user_id: string;
  goal_id: string;
  amount: number;
  date: string;
  description: string | null;
  origin_redeem_transaction_id: string | null; // null = informed yield; set = recognized inside a redeem (cascades with it)
  created_at: string;
}

export interface CardPurchaseRow {
  id: string;
  user_id: string;
  credit_card_id: string;
  amount: number;
  purchase_date: string;
  description: string | null;
  category_id: string | null;
  subcategory_id: string | null;
  installments: number;
  is_reservoir: boolean;
  fixed_expense_id: string | null;
  paid_through_competence: string | null;
  created_at: string;
}

export interface CardInstallmentRow {
  id: string;
  purchase_id: string;
  credit_card_id: string;
  competence: string;
  amount: number;
  paid_before_system: boolean;
  created_at: string;
}

export interface CardPaymentRow {
  id: string;
  user_id: string;
  credit_card_id: string;
  account_id: string;
  transaction_id: string;
  amount: number;
  payment_date: string;
  created_at: string;
}

// migration 0019 — a credit against the card that reduces the amount owed like a payment,
// with no paying account behind it (the credit came from the merchant/issuer). Full refund
// only: UNIQUE (card_purchase_id). See AI_CONTEXT.md "Estorno" and "Crédito no Cartão".
export interface CardRefundRow {
  id: string;
  user_id: string;
  card_purchase_id: string | null; // NULL = standalone credit ("Lançar crédito", migration 0040)
  credit_card_id: string;
  category_id: string; // "Estorno" (full refund) or "Crédito no Cartão" (standalone credit) — both is_system INCOME
  amount: number;
  refund_date: string; // real date of the credit
  competence: string; // 1st of the month of the invoice it lands on (migration 0041) — drives every card figure + dashboard income month
  description: string | null; // 0040
  created_at: string;
}

export interface DebtRow {
  id: string;
  user_id: string;
  agent: string;
  side: DebtSide;
  kind: DebtKind;
  initial_balance: number;
  default_category_id: string | null;
  monthly_amount: number | null;
  due_day: number | null;
  start_competence: string | null; // INSTALLMENT_PLAN only — "YYYY-MM-DD" (first of month), migration 0032
  active: boolean;
  created_at: string;
}

export interface DebtTransactionRow {
  id: string;
  debt_id: string;
  amount: number;
  description: string | null;
  linked_transaction_id: string | null;
  date: string;
  created_at: string;
}

export interface ReservoirRow {
  id: string;
  user_id: string;
  name: string;
  category_id: string | null;
  subcategory_id: string | null;
  active: boolean;
  created_at: string;
}

export interface ReservoirTransactionRow {
  id: string;
  reservoir_id: string;
  amount: number;
  gross_amount: number | null;
  percentage: number | null;
  description: string | null;
  linked_transaction_id: string | null;
  linked_card_purchase_id: string | null;
  date: string;
  created_at: string;
}

export interface BudgetRow {
  id: string;
  user_id: string;
  category_id: string | null;
  subcategory_id: string | null;
  amount: number;
  start_competence: string; // migration 0045 — first month (1st day) this amount is in effect
  end_competence: string | null; // last month; null = open-ended
  active: boolean;
  created_at: string;
}

/** Migration 0042 — saved report filters. */
export interface ReportRow {
  id: string;
  user_id: string;
  name: string;
  period_preset: string;
  period_start: string | null;
  period_end: string | null;
  /** Migration 0044 — that end of a custom period is "hoje" (its date column is null). */
  period_start_today: boolean;
  period_end_today: boolean;
  card_basis: "competence" | "purchase";
  include_projections: boolean;
  category_ids: string[];
  subcategory_ids: string[];
  account_ids: string[];
  description_search: string | null;
  created_at: string;
  updated_at: string;
}
