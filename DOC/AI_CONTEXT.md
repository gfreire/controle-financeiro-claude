# Financial Control System — AI Context

Domain rules and business logic, so an AI code generator implements system behavior
correctly. Read together with `ARCHITECTURE.md`.

**Scope of this file: current rules, in present tense, plus the load-bearing "why we chose X
over Y".** The dated chronology of how each rule was reached — corrections made mid-design,
resolved bugs, verbose per-migration prose — lives in `DOC/HISTORY.md` (not auto-loaded).
Consult it only when a rule here looks arbitrary and you need the reasoning before changing
it. `schema.sql`/`seed.sql` and `supabase/migrations/` are the source of truth for schema.

---

# System Purpose

Personal financial management for the owner and a closed group of friends, each with **fully
isolated data** (RLS, see `ARCHITECTURE.md` → "Multi-tenant / Access Model"). Not commercial.
Focused on financial analysis and insight, not just record-keeping. All financial entry is
manual.

**Open Finance / bank sync is out of scope, permanently.** A proprietary integration is
legally blocked (only Central-Bank-authorized institutions can be Open Finance participants
in Brazil); a paid aggregator (Pluggy) starts at R$ 2.500/month, unfeasible for a friend
project. OFX file import was considered as a lighter alternative but is deferred indefinitely.

---

# Core Entities

Accounts, Transactions, Credit Cards (Purchases/Installments/Payments), Categories,
Subcategories, Reservoirs, Debts, Goals, Budgets, Fixed Expenses, Financial Institutions.

---

# Accounts

Real money locations. `type`: `CASH`, `BANK`, `CREDIT_CARD`. Each type has a 1:1 extension
table:

- `CASH` → `cash_accounts.initial_balance`
- `BANK` → `bank_accounts.initial_balance`, `bank_accounts.overdraft_limit`
- `CREDIT_CARD` → `credit_cards.closing_day`, `credit_cards.due_day`, `credit_cards.credit_limit`

For CASH/BANK: `balance = initial_balance + SUM(transactions affecting the account)`.

- **`closing_day`/`due_day` are constrained 1-28** (not 1-31), so a card never has to
  special-case February. Enforced in `src/lib/validations/accounts.ts` and mirrored as HTML
  `min`/`max`. These are what let the system compute a purchase's competence month.
- **`credit_limit` is required and must be `> 0` for every `CREDIT_CARD`** (`NOT NULL CHECK`).
  It can be edited but never cleared/zeroed. What is *soft-enforced only*: a purchase that
  would push the outstanding balance past the limit is **not blocked** — the UI shows a
  warning ("you may have forgotten to log the invoice payment, or made a mistake") and
  requires an explicit "insert anyway" acknowledgment. A real unlogged payment and a genuine
  data-entry mistake are both things the user needs to see and decide about, not be locked
  out of.
- **`credit_limit` and `overdraft_limit` are user-editable at any time** via the account's
  quick-action dialog. Banks change these outside the user's control, so locking them to
  creation time drifts from reality. Changing a limit never rewrites past purchases or
  warnings — it only changes the threshold for *future* soft-limit checks.
- **The quick-action dialog is "Editar Conta" (CASH/BANK) / "Editar Cartão" (CREDIT_CARD)**
  (`limit-adjust-dialog.tsx` / `LimitAdjustDialog` — file/component name kept from when it
  was "Ajustar Limite"). It edits: `name` (all types); `institution_id` +
  `credit_limit`/`overdraft_limit` (BANK/CREDIT_CARD); `closing_day`/`due_day` (CREDIT_CARD).
  For `CASH` it collapses to the name field alone. `updateAccount` accepts a partial
  `AccountInput`; `updateAccountAction` runs `updateAccountSchema.parse({ id, ...input })`.
- **`AccountCard` shows a `CREDIT_CARD`'s usage exactly like the Cards page** — the same
  `getCardSummary(cardId, currentMonth, creditLimit)` and `totalCommitted / creditLimit`
  block. The two screens must never show conflicting numbers for the same card.
- **Inconsistency warning** — `account-card.tsx#getInconsistency(account, cardSummary)`
  returns a reason string or `null`, shown as a red line with a `TriangleAlert` under the account
  name (visible text — a `title` never shows on touch): CASH balance `< 0`; BANK `balance <
  -(overdraftLimit ?? 0)`; `CardSummaryDTO.totalCommitted > creditLimit`. A pure figure
  comparison, not aggregation — runs in the component. No dashboard equivalent.
- **CASH accounts never show the institution selector** — cash in hand isn't tied to a bank.
  `institution_id` stays a valid nullable column at the schema level; the change is UI-only.
- Accounts may reference a `financial_institutions` catalog entry (global, no `user_id`) for
  branding. A plain lookup, not a limiter — a user can have any number of accounts/cards,
  several pointing at the same institution. `financial_institutions` carries only `color` (no
  `icon` — no emoji meaningfully distinguishes banks, and real logos raise IP concerns).
  `categories` carries `color` + `icon` (emoji). All presentational — no logic depends on
  them.

---

# Transactions

Types: `INCOME`, `EXPENSE`, `TRANSFER`, `CREDIT_CARD_PAYMENT`, `RESERVE`, `REDEEM`.

One table, `origin_account_id` + `destination_account_id`:

- `INCOME`: destination only.
- `EXPENSE`: origin only.
- `TRANSFER`: both — moving money between the user's own accounts. **Never in analytics.**
  A blank description defaults to `"Transferência entre contas"` server-side
  (`transactions.service.ts#resolveDescription`, on create and when an edit clears it); the form
  shows it as the placeholder. Same idea as `registerCardPayment`'s default.
- `CREDIT_CARD_PAYMENT`: origin = paying account, destination = credit card account.
- `RESERVE` / `REDEEM`: Meta aporte/resgate (see "Metas"). Move CASH/BANK balances like
  `TRANSFER`, never counted as INCOME/EXPENSE.

**Every create, and a full edit that carries `type`, writes the row in that type's shape**
(`transactions.service.ts#sidesAndCategoryForType`): an omitted side/category means "none", not
"keep" — INCOME clears `origin_account_id`/subcategory, EXPENSE clears `destination_account_id`.
The form also sends only the fields its type shows — hidden ones may hold a pre-filled account.
Without it, switching INCOME → EXPENSE kept the old destination and `getAccountBalance` (which
sums both sides regardless of type) cancelled the expense out. Partial edits without `type`
(the Explorer's inline edit) stay partial.

**Row labels** (`src/lib/utils/transaction-labels.ts`, display only — the stored description stays
empty): a row with no description shows its subcategory name, else its category name
(`displayDescription`, same fallback as the Cards invoice list) — in the Explorer and the
`/budgets` per-box list. A card-installment row's badge is "cartão" (1x) or "cartão · parcela N/total"
(`installmentBadgeLabel`). In reports its date is the invoice due date, prefixed "venc. dd/mm/aaaa";
on the dashboard/Movimentações it's the plain purchase date — the owner found a "compra" prefix
redundant next to the "parcela N/total" badge.

**Dashboard analytics only ever read from `transactions` (`type in ('INCOME','EXPENSE')`) and
`card_installments`.**

**The "Transações" screen (`/transactions`; called "Movimentações" until 2026-12-21) lists everything of the month** (owner's call, 2026-12-21): every `transactions`
type plus the card installments billed in the month's invoices, dated on the purchase date — the
same card rows as the dashboard Explorer — and the card credits/refunds landing on those invoices
(`card_refunds` by `competence`, green, dated on the credit's real date; a standalone one can be deleted
right there, a full refund can't). A list, not a total, so a card payment and the
installments it pays both show. Cartões stays the place to edit/delete a purchase.

**`CREDIT_CARD_PAYMENT` has exactly one flow**: "Pagar fatura" / `PaymentForm`
(`cards.service.ts#registerCardPayment`), which creates the `transactions` row and the linked
`card_payments` metadata row together. Reachable from the Cards page ("Fatura ▾" and "Nova
movimentação") and from `/transactions`' "Nova transação" → "Pagar fatura" — always the same
form, never the plain transaction form, which only offers `EXPENSE`/`INCOME`/`TRANSFER`. "Pagar fatura" suggests the statement balance due through
today's real month (`getCardBalanceThroughMonth`), not the lifetime balance.

**Editing / deleting a payment** keeps both rows in step. Edit: the pencil on a "Pagamento de
Cartão" row in Lançamentos opens the same `PaymentForm` in edit mode → `updateCardPayment`
(conta pagadora, valor, data on the transaction AND its `card_payments` row; the card itself
never changes — wrong card = delete and pay again). Delete: `deleteTransaction` removes the
`card_payments` row first, then the transaction (`card_payments.transaction_id` has no ON
DELETE, so deleting the transaction alone fails on the FK).

`registerCardPayment` defaults the description to `"Pagamento da fatura do cartão {nome}"` and
tags the transaction with the `is_system` `EXPENSE` category `Pagamento de Cartão` (migration
`0031`) — automatically, a label only, changes nothing in analytics.

---

# Credit Card Purchases / Installments / Payments

A `card_purchases` row generates N `card_installments`, one per installment, each with its
own **competence date** computed from `purchase_date` + the card's `closing_day`/`due_day` —
**never the raw purchase date**.

**Central rule: analytics always use installment competence date, never purchase date.**
Example: purchase Feb 28, 3 installments → competence Mar/Apr/May, never counted in February.

**Competence month formula** (`calculateInstallmentCompetences`, `src/lib/utils/date.ts`),
two steps:
1. Which billing cycle the purchase falls into — made after `closing_day` rolls into the
   cycle closing the *following* month (`pushedToNextMonth`).
2. Which calendar month that cycle's invoice is due in —
   `dueMonthOffset = dueDay <= closingDay ? 1 : 0`. (A `due_day <= closing_day` card, e.g.
   closes-28th/due-10th, has its due date in the *next* month.)

The purchase form defaults the first installment's competence month to this calculation but
it's directly overridable via a month picker (the user may not remember the exact closing
date). `initialCompetenceMonth(purchaseDate, card)` seeds the field on open and after a
create. The override replaces the anchor month only; "add one month per subsequent
installment" and rounding still apply
(`calculateInstallmentCompetencesFromAnchorMonth`).

- `card_purchases` is **metadata only**, never a direct analytics source.
- **Editing a purchase rolls back and re-registers**: every installment is deleted and
  regenerated from the new values, never patched installment-by-installment (this keeps the
  rounding rule correct after an edit). **Only when a schedule-shaping value actually changed**
  (amount, purchase date, installment count, card, first-competence month vs. the current 1st
  installment, `paid_through_competence`) — compared against what's stored, because the full
  edit form always sends every field. A description/category-only edit keeps the installments
  untouched, so a manual "Vigência das parcelas", an "Antecipar parcelas" or a refund's advance
  survives it. Deleting a purchase cascades its installments.
- **`installment_number`/`total_installments` are not stored columns** — derive by ordering
  the purchase's installments by `competence` (total count is `card_purchases.installments`).
  Number first over **all** the purchase's installments, filter for display second — filtering
  then numbering mislabels a purchase's 3rd installment as "1/N" when its 1st/2nd fall
  outside the window.
- **Rounding**: any remainder from dividing the total goes to the **first** installment
  (100 ÷ 3 = 33.34 / 33.33 / 33.33).
- Paying the bill (`card_payments`) creates a `transactions` row (`CREDIT_CARD_PAYMENT`) + a
  `card_payments` metadata row linked via `transaction_id`.

## Two "how much is used" figures — never conflate them

- **Against the credit limit** — `CardSummaryDTO.totalCommitted` (`getCardTotalCommitted`):
  every installment ever generated (past, current, **and future not-yet-due**) with
  `paid_before_system = false`, minus every payment **and every `card_refunds`** ever made,
  floored at 0. A real issuer counts an installment plan against the limit the moment it's
  committed.
- **What to pay right now** — `CardSummaryDTO.usedThroughCurrentMonth`
  (`getCardBalanceThroughMonth`): installments with competence through **today's real month**
  and `paid_before_system = false`, minus payments and refunds through that month, floored at
  0. Excludes future not-yet-due installments on purpose. This drives "Pagar fatura" and
  stays anchored to today even while the page browses another month.
- `currentMonthInvoice` — a third figure: sum of installments whose competence falls in the
  **viewed** month (follows the `MonthNav` filter). Gross — does **not** exclude
  `paid_before_system` installments (it's the historical billed fact).

## Compras retroativas (backfill of installments already paid before the system)

Lets a user register a whole installment purchase from before they started using the system
(real total, real date, real count) and mark up to which month it was already paid outside
the system.

- `card_purchases.paid_through_competence` (user input, a month) → `card_installments.paid_before_system`
  (derived per installment in `createCardPurchase`/`updateCardPurchase`): every installment
  with `competence <= paid_through_competence` is flagged `true`. Always a **contiguous
  prefix** from installment 1 — no per-installment UI toggle.
- The flag **excludes** the installment from the card's outstanding/committed balance
  (`getCardBalanceThroughMonth`/`getCardTotalCommitted` and thus
  `usedThroughCurrentMonth`/`totalCommitted`) — settled, just not through a tracked payment.
  `currentMonthInvoice` does **not** exclude it.
- The flag changes **nothing** in expense-by-category analytics — the installment counts as a
  normal EXPENSE of its category/competence month.
- The flag amount **counts as synthetic INCOME**, grouped under the `is_system` INCOME
  category **"Compras retroativas"** (migration `0030`, one row — the EXPENSE side already
  has the purchase's real spending category). `fetchPeriodEntries` emits these installments
  as `INCOME` entries. It feeds `getFinancialSummary`, `getMonthlyEvolution`, **and the
  income-by-category donut** (so those reconcile). Never a real `transactions` row.
  - **Filter semantics**: the dashboard category filter matches the "Compras retroativas"
    system-category id, **not** the purchase's spending category. A subcategory or
    `uncategorizedOnly` filter excludes it entirely (same as `card_refunds`).
  - **Not in the Explorador de Lançamentos** — no synthetic row. The installment already
    appears there as an EXPENSE row with a "paga antes do sistema" badge. Clicking the
    "Compras retroativas" income slice filters the Explorer to empty (same as "Estorno").
- `FinancialSummaryDTO.retroactiveIncomeAmount` — the period's R$ total under that category.
  A distinct signal from `Ajuste` (which is about bookkeeping looseness) — this is about a
  purchase genuinely predating the system. Currently no UI consumer.
- `paid_through_competence` cannot be a future month (validated client + service).
- Editing follows the same rollback-and-re-register rule — the flag is recomputed from
  scratch for every generated installment.

## Fatura — paid / partial indicator

`card_payments` has no month/competence column, so "how much of THIS month's invoice is
paid" is derived: `CardSummaryDTO.currentMonthPaidAmount`, assuming a payment always settles
the **oldest open competence first** (the same assumption `getCardBalanceThroughMonth` /
`overdueAmount` already make). Concretely: a `paid_before_system` installment of the viewed
month counts paid outright; the rest is covered by whatever's left of all-time
`card_payments` **+ `card_refunds` whose `competence` is the viewed month or earlier** after
settling every non-`paid_before_system` installment strictly before the viewed month.

This is a heuristic, not a real allocation — a payment made today to prepay a future invoice
still shows as clearing the oldest month first. Accepted: the common case ("fatura de 650,
paguei 600, faltam 50" — partial payment of the most recent open invoice) is covered
correctly.

`src/components/ui/invoice-paid-badge.tsx` (shared by `/cards` and `AccountCard`): nothing
when `currentMonthPaidAmount === 0`; green "Paga" when `>= currentMonthInvoice`; yellow
"`{pago}` pago · faltam `{resto}`" when partial. The math and the "Paga" threshold live in
`src/lib/utils/invoice.ts` (`computeInvoicePaidAmount`, `isInvoiceFullyPaid`), shared with
"Vigência das parcelas" so a paid invoice is the same thing everywhere.

## Fatura aberta vs. fatura do mês visualizado

Once `closing_day` has passed within the viewed month, "the invoice being displayed"
(closed, awaiting payment) and "the invoice still open" (accumulating new charges now) are
different — the open one may already be next month's competence.

`CardSummaryDTO.openInvoiceMonth`/`openInvoiceAmount` — the competence a purchase made
**today** would fall in (`calculateInstallmentCompetences(todayIso(), …)`), always anchored
to today. `openInvoiceAmount` is gross (same convention as `currentMonthInvoice`).

`/cards` and `AccountCard` render a second "Fatura aberta ({mês}): {valor}" line **only when
`openInvoiceMonth` differs** from the month on the first line.

## Mês inicial de `/cards`

`cards.service.ts#getDefaultCardsMonth()` decides the month `/cards` opens on when there's no
`?month=` in the URL:

- **next month** when (a) `getCardBalanceThroughMonth(card, todayMonth) === 0` for **every**
  card (nothing to pay now — that figure is already net of payments and refunds and includes
  prior-month overdue) **and** (b) next month has `card_installments`.
- **today's month** otherwise.

Only the default — any explicit navigation (`MonthNav` arrows, "Hoje", month picker) writes
`?month=` and takes over. `MonthNav` receives the server-resolved month as a prop and falls
back to it. Based on `getCardBalanceThroughMonth`, not `currentMonthInvoice`/
`currentMonthPaidAmount` — that pair doesn't discount refunds.

## Antecipar parcelas

`cards.service.ts#advancePurchaseInstallments(purchaseId, count)` — from a purchase's
not-yet-billed installments (`getPurchaseFutureInstallments`, ordered by `competence`,
excluding `paid_before_system`), the user picks **how many** (`count`, not necessarily all):
1. The `count` nearest go to the open-invoice competence (anchored to today).
2. The rest are renumbered contiguously right after — open-invoice month +1, +2, … — with no
   gap, shortening the whole plan by `count` months.

**Never creates `transactions`/`card_payments`** — pure `UPDATE card_installments SET
competence`. Same as `refundCardPurchase` does, but partial and user-chosen. To actually pay
the now-current installments, the user still uses "Pagar fatura" afterward. Doesn't change
`totalCommitted` (sums by competence regardless). Button (⏩) appears per purchase when
`remainingInstallmentsCount > 0` and the purchase isn't refunded; the "how many" field
accepts 1..`remainingInstallmentsCount`.

## Vigência das parcelas (per-installment competence)

Issuers disagree on a purchase that lands on/near the closing day: one bank skips a month and
never bills two installments of the same purchase in one invoice (the whole plan ends a month
later); another allows two in the same invoice. No rule can be inferred, so the user mirrors the
real invoice by hand. `cards.service.ts#updatePurchaseInstallmentCompetences(purchaseId, items)`
(dialog `InstallmentScheduleDialog`, 📅 icon per purchase, only `installments > 1` and not
refunded); the list comes from `getPurchaseInstallmentSchedule`.

- Pure `UPDATE card_installments SET competence` (written as `YYYY-MM-{due_day}`), like
  "Antecipar"/refund — never a payment, never touches amounts.
- `items` = every installment, in schedule order (competence, ties by id — the same order every
  "N/total" label uses). Months must be **non-decreasing** (two in one month is allowed), so the
  derived numbering never reshuffles.
- `paid_before_system` installments are locked (their flag is a contiguous prefix from
  `paid_through_competence`). A refunded purchase can't be edited.
- **A paid invoice is never changed** (user's rule, 2026-12-13): an installment whose invoice is
  fully paid (same "Paga" rule as /cards, evaluated per month by `getCardPaidInvoiceMonths`) shows
  the green "Paga" mark and is locked; no installment may move INTO a paid invoice either. Both
  checked in the UI and again in `updatePurchaseInstallmentCompetences`.
- "Fatura atual" (yellow, clock icon) marks the installment(s) in the open invoice — the same
  month "Antecipar parcelas" targets — and follows the month picked. It stays **editable**: fixing
  the installment the bank pushed out of the current invoice is the reason the editor exists.
- UI: "Mover as parcelas seguintes junto" (default on) shifts every later unlocked installment by
  the same number of months — the common "the bank pushed it a month" case. Locked rows (before
  the system or paid invoice) are never shifted.
- Regenerating the purchase (see "Editing a purchase" above) discards the manual schedule; the
  edit form says so.

## Filters are multi-select

Owner's rule (2026-12-21): every account/card and category/subcategory filter accepts several
values, like the dashboard's category filter — dashboard (`accounts`, `categories`), Movimentações
(`accountId`, `categoryId`, `subcategoryId`), Cartões (`cardId`, `categoryId`, `subcategoryId`),
reports. Same picker everywhere (`CategoryCheckboxFilter` + `lib/utils/filter-groups.ts`); the URL
keeps the old param names with comma-separated ids, so a single-id link (e.g. from `AccountCard`)
still works. The subcategory picker appears once a category is chosen and offers that selection's
subcategories. Tipo (Movimentações) and tipo de compra (Cartões) stay single.
On a phone (below `sm:`) the filters of the three pages collapse into one "Filtros (N)" button
(N = active filters) that opens a dialog with the same controls, like the report's "Editar
filtros" (`components/ui/filters-bar.tsx`, `FiltersBar`); from `sm:` up they stay inline. The
dashboard's month picker stays outside the dialog. Owner's call: one tap more, but no longer two or
three rows of filters before the first number.

## Cards page list filters

`CardFilters` (URL params): cartão, categoria/subcategoria (these three multi-select,
comma-separated ids), tipo de compra (`?purchaseType=` —
absent = "Todas as compras" (default), `single` = "À vista" (1x), `installment` = "Parceladas"
(2x+), by `card_purchases.installments`), and "Buscar". All of them only filter the per-card
invoice list — never the card summary figures, the evolution chart or the donut.

## Cards page empty state

`/cards` with zero cards → "Criar cartão de crédito" navigates to
`/accounts?newAccountType=CREDIT_CARD`; `AccountsPage` passes `initialOpen`/`initialType`
into `AccountFormDialog` so the dialog opens pre-set to `CREDIT_CARD`.

---

# Categories and Subcategories

Categories = broad areas (Food, Housing, Transport). Subcategories = detail (Groceries,
Restaurants).

**Income categories never have subcategories** — detail goes in the transaction's
`description`. Enforced in `src/lib/validations` **and** in `categories.service.ts#createSubcategory`
(throws for an `INCOME` parent), not by a DB constraint.

## `is_default` vs `is_system` — two distinct, non-overlapping flags

Both live on rows with `user_id IS NULL`; they never overlap.

- **`is_default = true`**: the onboarding starter pack (Moradia, Alimentação, Transporte,
  Salário, Investimentos, …). At signup the user picks which apply; the system **copies** the
  selected rows into their own `user_id`. Never queried directly after that — they exist only
  to be copied.
- **`is_system = true`**: a small permanent global catalog — **never copied, never editable,
  available to every user directly** (`user_id = auth.uid() OR is_system = true`). Currently:
  `Juros` (EXPENSE), `Rendimentos` (INCOME), `Ajuste` (INCOME + EXPENSE), `Estorno` (INCOME
  + EXPENSE, migration `0019`), `Compras retroativas` (INCOME only, `0030`), `Pagamento de
  Cartão` (EXPENSE only, `0031`), `Resgate de Meta Concluída` / `Resgate de Meta Antecipado`
  (INCOME, `0036`), `Crédito no Cartão` (INCOME only, `0040`).
  - **None is ever selectable from a form.** `CategorySelect` filters `!c.isSystem`;
    `EditableCategoryCell` shows a row already tagged with one as plain text, not a dropdown.
    Each is applied only by its own dedicated flow (`registerYield`,
    `reconcileAccountBalance`, `registerInterest`, `refundCardPurchase`/`refundTransaction`,
    retroactive-purchase computed income, `registerCardPayment`, `redeemGoal`,
    `registerGoalYield`, `registerCardCredit`).
  - The dashboard/Cards/Transactions **filter** dropdowns are separate components and
    deliberately still list them.

**No foreign key between an `is_default` copy and its source.** The only "link" is the name,
at copy time. `is_system` rows are never copied — they stay global forever.

Users can create a category/subcategory **inline** from the transaction or card-purchase form
(a small popover: name, curated emoji icon, color) without leaving the screen. The shared
picker is `CategorySelect`/`SubcategorySelect` (`src/features/categories/components/category-select.tsx`),
used by every form that assigns a category, with a "Nova categoria/subcategoria" item at the
end of the same dropdown.

## Name uniqueness

Only the **literal** duplicate name is blocked, and only within the same tree:

- `categories`: unique per `(user_id, type, name)` — a user can't have two `EXPENSE`
  categories named "Mercado", but the same name can exist once per `type` (this is why
  `Ajuste`/`Estorno` need two rows each, not a conflict).
- `subcategories`: unique per `(category_id, name)` — "Outros" can exist under many
  categories, not twice under one.

Semantically similar names side by side are fine (`iFood` + `Delivery` under one category).

## Onboarding

Reusable, not one-shot. `/onboarding` shows a tree picker (category checkbox + nested
subcategory checkboxes — uncheck one subcategory, keep the rest). `profiles.onboarding_completed`
(migration `0004`) gates every `(app)` page until set. Reopened from Settings ("Importar
categorias padrão") to import categories skipped the first time.

- **The re-import picker always shows the FULL `is_default` catalog**, each item annotated
  `alreadyImported` (matched by `(type, name)` — no FK). Already-imported items render
  checked+disabled with a "Já importada" badge (browsers omit disabled checkboxes from
  `FormData`, so the action only ever gets genuinely new selections).
- `copyDefaultCategories`: a selected subcategory whose parent category isn't among the
  selected ids is attached to the user's **existing** category copy (resolved by
  `(type, name)`), not a duplicate.

**Onboarding — conta padrão.** `public.handle_new_user()` (trigger `on_auth_user_created`,
migration `0003`, updated by `0025`) inserts a `CASH` account named "Carteira"
(`initial_balance = 0`) in the same insert that creates `profiles` — every new user has an
account before reaching the dashboard. First-time flow: **account** (`/onboarding/account` —
just confirm the wallet's real balance) → **categories** (`/onboarding` — only 5 pre-checked:
`QUICK_START_CATEGORY_NAMES` = Alimentação, Compras, Moradia, Transporte, Salário, an
onboarding-screen-only list unrelated to `is_default`) → **budget** (`/onboarding/budget`,
skippable) → dashboard. `signUp` and the `(app)` layout gate redirect to `/onboarding/account`.
`completeOnboarding` goes to `/onboarding/budget` whenever `isFirstTime`. Once onboarding is
completed, `/onboarding/account` redirects to `/dashboard` and `completeOnboardingAccount` refuses:
it writes the Carteira's `initial_balance`, so reopening it from an old link or the back button
would silently change the balance (use "Ajustar Saldo"). `/onboarding/budget` can't be gated on
`onboarding_completed` (it's already true when the first-time flow gets there), so it redirects
to `/budgets` once the current month has a budget instead.

## Per-screen help

A `?` button (`src/components/ui/help-button.tsx`, `HelpButton`) in every main page's header
opens a short static popover (2-3 sentences) with that screen's essentials. Deliberately not
a spotlight tour — "tutorial tem que ser o básico de cada tela".

## Deleting a category or subcategory — guided reassignment

`category_id`/`subcategory_id` on `transactions`, `card_purchases`, `budgets`,
`fixed_expenses`, `reservoirs`, and `debts.default_category_id` are all nullable but **not**
`ON DELETE CASCADE`/`SET NULL` — a `DELETE` of a still-referenced category simply fails
(default `RESTRICT`). This forces every deletion through the app-level flow:

1. Count every referencing row (`transactions`, `card_purchases`, plus any
   `budgets`/`fixed_expenses`/`reservoirs`/`debts` still configured to use it) and show a
   preview (~last 10).
2. The user picks **one** action, applied as a single batch:
   - **Reassign** to a different category (and/or subcategory).
   - **Fall back to the parent category** (subcategory deletion only) — clears
     `subcategory_id`, keeps `category_id`.
   - **Leave uncategorized** — clears both. Uncategorized rows are a tolerated state, not an
     error.
3. Only after the batch clears every reference does the `DELETE` run (`RESTRICT` guarantees
   the ordering).

`reassignCategory` is exclusive to this flow — there is no standalone bulk-reassign action.
When reassigning away from a subcategory it writes **both** `category_id` and
`subcategory_id`. The reassign-target list is filtered to the source's own `type`.

---

# Juros, Rendimentos e Ajuste — `is_system` categories

Three permanent global categories: `Juros` (EXPENSE), `Rendimentos` (INCOME), `Ajuste` (two
rows, INCOME + EXPENSE — every category requires a `type`; the user just sees "Ajuste", the
direction is visible from the transaction's own amount).

## Juros — "Lançar Juros" (dedicated action)

`accounts.service.ts#registerInterest({ accountId, amount, date? })` — an **explicit amount**
(not a delta against an informed balance, unlike `registerYield`/`reconcileAccountBalance`).
The account's `type`, read from the DB (never from the client), decides the write:

- **`CASH`/`BANK`** → a `transactions` `EXPENSE` against the account, category `Juros`,
  default description `"Lançamento de juros — {conta}"` (e.g. overdraft interest).
- **`CREDIT_CARD`** → a 1x `card_purchases`, category `Juros`, competence derived normally
  from `closing_day`/`due_day` (the invoice's interest line) — flows through
  `card_purchases` → `card_installments` like any purchase.
- `amount <= 0` → no-op.

UI: "Lançar Juros" in the account card's menu (`type === "BANK"` only, same criterion as
"Informar Rendimento"); and on the Cards page, "Pagar fatura" is now a "Fatura ▾" menu with
"Pagar fatura" + "Lançar juros". Dialog: `src/features/accounts/components/interest-dialog.tsx`
(`InterestDialog`, shared), with value, date, and an **optional `base × %` calculator** that
fills the value once (one-directional, like `DebtTransactionDialog`'s); typing the value by hand
clears base and %, which would no longer match it.

## Rendimentos — "Informar Rendimento" (cofrinho check-in)

`registerYield(accountId, realBalance)` → the user enters the account's current real balance;
the system compares it to the calculated balance and creates **one INCOME transaction,
category `Rendimentos`, for the difference**. For a "cofrinho" that yields daily but the user
doesn't want to log day by day. **`BANK`-only** — physical cash doesn't yield.

**Dialog (`BalanceAdjustDialog`, shared with "Ajustar Saldo")**: two optional, linked fields —
"Valor do rendimento" (or "Diferença" for Ajuste) and "Saldo real atual". Typing in either
recomputes the other against the calculated balance (`addMoney`/`subtractMoney`); the user fills
whichever number they have. The server contract is unchanged — the action still receives
`realBalance`.

## Ajuste — balance reconciliation

`reconcileAccountBalance(accountId, realBalance)` → same delta mechanic, but the transaction
is tagged `Ajuste` (INCOME or EXPENSE row, matching the transaction's own type). For when the
gap is clearly **not** yield — many untracked movements, or the user lost track and wants to
fix the number going forward without attributing a cause. Available for **CASH and BANK**.
`CREDIT_CARD` is out of scope for both actions.

- The choice between the two is the **user's** — the system only computes the delta, never
  auto-classifies.
- Zero delta on either → nothing is created.
- Both default the description to `"Informar Rendimento — {conta}"` /
  `"Ajustar Saldo — {conta}"`.
- **Dashboard signal**: a high `Ajuste` share means the user isn't logging carefully —
  `FinancialSummaryDTO.adjustmentAmount` (the period's R$ total under `Ajuste`) is shown as a
  badge next to Balanço Mensal, always `variant="warning"`.

---

# Estorno — `is_system` category

For recording a **refund**, which can happen months after the original purchase. The solution
never "goes back in time" — it always records the refund on the date it actually happened.
**Full refund only** — the amount is always the original total, never client-supplied or
editable; only the date is. `Estorno` is a pair (`EXPENSE` + `INCOME`, migration `0019`).

**Card purchase** — `cards.service.ts#refundCardPurchase(purchaseId, refundDate)`, three
things together:
1. The purchase's `category_id`/`subcategory_id` is reclassified to `Estorno` (`EXPENSE`) —
   this moves the value out of the original category's charts/sums from then on
   (`card_installments` inherits the category via join). The gross spend doesn't disappear,
   it just shows under "Estorno" (same transparency philosophy as `Ajuste`/`Rendimentos`).
2. **Every not-yet-billed installment is advanced to the invoice open at `refundDate`** —
   replicating the real issuer: a refunded purchase's future installments don't keep pinging
   through their original months, the remainder is dumped into the open invoice at once.
   `UPDATE card_installments SET competence = <that competence> WHERE purchase_id = … AND
   competence > <that competence>`. An already-billed installment is never touched. Multiple
   installments can share a `competence` — matches the real invoice; "N/total" numbering is
   cosmetically ambiguous but affects no total.
3. A `card_refunds` row is inserted — a **credit that reduces the amount owed exactly like a
   payment would**, with no paying account behind it (the credit came from the
   merchant/issuer). `UNIQUE (card_purchase_id)` prevents refunding the same purchase twice.

`card_refunds` effects:
- **Every `card_refunds` row carries `competence`** (migration `0041`, 1st of month) — the
  invoice it lands on. `refundCardPurchase` sets it to the invoice open at `refundDate`;
  `registerCardCredit` takes it from the user (suggested the same way, overridable). It — not
  `refund_date` — positions the credit in every card figure and in the dashboard.
- `getCardSummary.currentMonthPaidAmount` **includes** refunds with competence through the
  viewed month in the same oldest-first pool as `card_payments` — a refund "pays" the
  oldest open competence and the excess cascades forward. A fully-refunded invoice shows
  "Paga" and drops off the dashboard's obligations list.
- `currentMonthInvoice` stays the **gross** billed value (historical fact — only the "paid"
  part reflects the refund). `getCardMonthlyEvolution` also adds refunds to the green (paid)
  part of the split — each month counts only refunds/credits whose `competence` is that month
  or earlier (same pool as `currentMonthPaidAmount`, via `computeInvoicePaidAmount`), so a
  credit on a future invoice never paints earlier months green.
- `CardSummaryDTO.creditBalance` (>= 0) = `(Σ payments + Σ refunds) − Σ installments
  !paid_before_system`, floored at 0 — the "saldo a favor" when the credit exceeds everything
  billed. Shown in green on `/cards` and `AccountCard`. **Never withdrawable**, never enters
  an account balance — only offsets the card's own future purchases/invoices.
  `getCardBalanceThroughMonth`/`getCardTotalCommitted` keep the `Math.max(0, …)` — the
  negative sign lives only in `creditBalance`.
- `card_refunds.category_id` is `Estorno` (`INCOME`) for a full refund (or "Crédito no Cartão"
  for a standalone credit) and counts as **real dashboard INCOME** in its `competence` month
  (never the original purchase's month — same "card analytics use competence" rule as installments) — computed in
  `fetchPeriodEntries`, with a real category, so it appears in the income-by-category charts
  (unlike "Compras retroativas", which has no real category).

**Transaction outside a card** — `transactions.service.ts#refundTransaction(transactionId,
refundDate)`: simpler, because real money returns to a real account. Reclassify the original
`EXPENSE` to `Estorno`; create a **new real `INCOME` transaction**, category `Estorno`, same
amount, credited to the same origin account, dated when the refund happened.
`transactions.refund_of_transaction_id` (self-FK, `ON DELETE SET NULL`) is traceability only.
Blocks a second refund by checking the original is already categorized `Estorno`.

- **Dashboard signal**: `FinancialSummaryDTO.refundAmount` — the period's R$ total flowing
  through "Estorno" (both directions, so ~2× a single refund). Currently no UI consumer.
- **Out of scope**: a card refund doesn't appear as its own row in the dashboard/reports Explorer — it does in Transações
  (only the original's recategorization is visible). No undo path — to reverse, recategorize
  manually and delete the `card_refunds` / income transaction by hand.

---

# Crédito no Cartão — crédito avulso na fatura (migration `0040`)

For a credit the issuer/merchant puts on the invoice that is **not** the full refund of a
registered purchase: a proportional/partial refund (e.g. Amazon crediting R$ 133,44 while keeping
the remaining installments scheduled), a bank reimbursement, cashback.
`cards.service.ts#registerCardCredit({ creditCardId, amount, date, competenceMonth?, description? })`.

- **It's a `card_refunds` row with `card_purchase_id = NULL`** (+ `description`). So it behaves
  exactly like the full refund's credit everywhere: pays down invoices oldest-first
  (`currentMonthPaidAmount`), reduces `getCardBalanceThroughMonth`/`getCardTotalCommitted`, feeds
  `creditBalance`, and is real dashboard INCOME in its `competence` month.
- **"Fatura" is editable** — like a purchase's "Mês da 1ª parcela": the form suggests the invoice
  open on the credit's date (`calculateInstallmentCompetences(date, closing, due)`, re-suggested
  when the date changes until the user touches it), and the user can pick another month (a closing
  that slipped because of a weekend). Stored as `card_refunds.competence`.
- **Never touches a purchase or installment** — no reclassification, no advancing. The original
  spending stays in its real category; the credit is income of its own, so the net is right
  without hiding what was charged.
- **Category is always the `is_system` INCOME "Crédito no Cartão"** — not "Estorno" (which means
  a full purchase refund with reclassification). No category picker; the reason goes in the
  description (default `"Crédito no cartão {nome}"`). Not in `FinancialSummaryDTO.refundAmount`
  (that one only sums "Estorno").
- **Shown on the invoice list in green (`+R$`)** on `/cards` — via `getCardCredits(cardId,
  month)`, every `card_refunds` (standalone and full refunds) whose `competence` is the viewed
  invoice. Hidden under a
  category/subcategory filter or a purchase-type filter. Presentation only — the invoice figures keep coming from
  `getCardSummary`.
- **Deletable** (`deleteCardCredit`) only when standalone; a full purchase refund still has no
  undo.
- Entry points: "Fatura ▾" → "Lançar crédito", and "Nova movimentação" → "Lançar Crédito".

# "Nova movimentação" — one button, a type picker as the first field

- **`/cards`** (`CardMovementDialog`): "Compra" (default — the purchase form) / "Informar Juros" /
  "Lançar Crédito" / "Pagar Fatura"; the last three add a card picker.
- **`/transactions`** ("Nova transação", `TransactionFormDialog`): **one** "Tipo de transação" picker
  (audit U4 — there used to be a second "Tipo" field under it), in three groups:
  - *Movimentações bancárias*: "Despesa" (default) / "Receita" / "Transferência entre contas" — the
    plain form; switching among them keeps what was typed. The group headers are what tell "Despesa"
    apart from a card purchase (owner's call: no "(conta ou dinheiro)" suffix needed).
  - *Cartão de crédito*: "Compra no cartão" (`PurchaseForm`, own card picker, `cardTotals` from the
    page) / "Pagar fatura" (`PaymentForm`; suggestion = `getCardBalanceThroughMonth(card,
    todayMonth)`, same as `/cards`) / "Lançar crédito no cartão" (`CardCreditForm`).
  - *Juros e ajustes*: "Lançar juros" (BANK accounts **and** cards in one picker —
    `registerInterest` branches on the type) / "Informar rendimento" (BANK) / "Ajustar saldo"
    (CASH + BANK; a card has no balance adjustment).
  An option with no eligible account/card is hidden. Editing a row shows a "Tipo" field with the three
  plain types only.
- Pure shortcuts: each option renders the same form body as the existing menu dialog
  (`PurchaseForm`, `InterestForm`, `CardCreditForm`, `PaymentForm`, `BalanceAdjustForm`) — every
  such dialog is a thin `Dialog` wrapper around an exported `XForm` with an `onDone` prop. No new
  service contract. (A user-configurable floating shortcuts menu is planned, not built.)

---

# Pagamento de Cartão — `is_system` category

`is_system` `EXPENSE` "Pagamento de Cartão" (migration `0031`, one row). Applied automatically
by `registerCardPayment` (via `insertCardPayment` / `getCardPaymentCategoryId`) to every
`CREDIT_CARD_PAYMENT` transaction — not a classification the user chooses, just the label of
the one flow that exists. Backfilled onto all existing `CREDIT_CARD_PAYMENT` rows.

- **Never user-selectable** (`is_system` ⇒ out of `CategorySelect`; `EditableCategoryCell`
  already shows any `CREDIT_CARD_PAYMENT` row as the fixed text "Pagamento de Cartão", an
  early return on `row.type`).
- **Documented exception to "a category's `type` matches the transaction's `type`"**: a
  `CREDIT_CARD_PAYMENT` is neither `INCOME` nor `EXPENSE` and has no `CategoryType`. `EXPENSE`
  was an explicit user choice (a bill payment is conceptually an outflow).
- **Not in analytics** — every relevant query restricts `type in ('INCOME','EXPENSE')`.
  Filtering the dashboard by "Pagamento de Cartão" returns nothing.
- **Useful in**: the `/transactions` category filter (`getTransactions` doesn't restrict
  `type` and does `eq("category_id", …)`), which groups the bill payments; and future
  reports.

---

# Reservoir (Cofre) — displayed as "Receita Programada"

Accumulated value that is **not yet real money** — projected or already-earned-but-not-yet-
received income (originated from freelance/session-based income; the model is generic).
**Display-only rename** — route (`/reservoirs`), tables (`reservoirs`,
`reservoir_transactions`), service, DTOs (`ReservoirDTO`, `ReservoirTransactionDTO`) all
unchanged. Search the codebase for `reservoir`.

`reservoirs` is the header (name + optional default `category_id`/`subcategory_id`).
`reservoir_transactions` is the ledger:

- **Accumulation entries** (`amount` positive): logged as soon as the user knows/estimates a
  value. No pending/confirmed status — every entry is just a value.
- **Withdrawal entries** (`amount` negative): logged when money is actually received into a
  real account. `withdrawReservoir` always creates a linked **INCOME `transactions`** row
  (`linked_transaction_id`) into a CASH/BANK account — there is currently **no card path**.
  `reservoir_transactions.linked_card_purchase_id` exists in the schema and
  `deleteReservoirTransaction` still handles it defensively, but nothing writes it today; a
  "withdraw onto a card" flow would be a future addition, not an existing one.

The withdrawal amount **need not match** the accumulated total — the balance
(`SUM(reservoir_transactions.amount)`) just carries the difference forward.

Default description (when blank): `"Movimentação da receita programada {nome}"` — applied
server-side to accrual, withdrawal, and the withdrawal's linked `transactions` row; the
accrual dialog also pre-fills it.

**Gross / percentage / net split (accrual entries only)** — three optional related fields:
`grossAmount`, `percentage`, `amount` (the net, which always drives the balance).
`amount = grossAmount × (percentage / 100)`.
- `amount` alone is the default, simplest case.
- `grossAmount` is always a direct user input, **never** auto-calculated.
- `percentage` and `amount` are the dependent pair: editing one recalculates the other, given
  `grossAmount` is present (`calculateGrossNetSplit`, `src/lib/utils`).
- Validation: `grossAmount` filled ⇒ `grossAmount >= amount`; `percentage`, when filled,
  0..100.

**Reservoir-level defaults** (migration `0010`): `reservoirs.default_percentage`,
`reservoirs.default_destination_account_id` pre-fill `AccrualDialog`'s `percentage` and
`WithdrawalDialog`'s `destinationAccountId`. Set at creation and editable later. Starting
values, not constraints.

**Reservoir must never affect account balances, income/expense totals, or analytics** — only
a withdrawal (which creates a real transaction) does.

**Deletion — hard delete, not the `active` soft-delete convention.** A reservoir needs no
guided reassignment — there's nothing to reassign — but a withdrawal's real linked row must
survive:
- `deleteReservoirTransaction(id)`: deletes one ledger row. If it's a withdrawal, the linked
  `transactions`/`card_purchases` row is deleted too (a ledger entry's only reason to exist
  *is* that specific withdrawal).
- `deleteReservoir(id)`: deletes the header; `reservoir_transactions` cascade (`ON DELETE
  CASCADE`). The cascade does **not** reach `transactions`/`card_purchases` (the FK points
  the other way, `ON DELETE SET NULL`) — every withdrawal stays intact in Lançamentos/Cartões,
  just no longer traceable to a reservoir.

Account pickers on `/reservoirs` use the shared `AccountSelect`.

---

# Metas ("Goals")

Internal feature `goals` (route `/goals`, `goals.service.ts`, `GoalDTO`), UI label "Metas".
The **mirror image of "Receita Programada"**: money the user **already has** and is actively
setting aside from an account toward an objective, with a target and — optionally — a monthly
contribution and/or a deadline.

| | Receita Programada | Meta |
|---|---|---|
| Represents | money I'll receive later | money I have and am setting aside |
| Positive entry | expected accrual | contribution (`RESERVE`) |
| Yields? | no (not real money yet) | yes (real money sitting still) |
| Withdrawal | money "arrives" → INCOME | money **returns** to the pocket → **not** new income (`REDEEM`) |
| Schedule | — | ahead/behind, `INSTALLMENT_PLAN` pattern (`0032`) |

## Tables and the money model

- **`goals`** (`0035`): `name`, `goal_target` (required, `> 0` — the donut's total), `start_competence`
  (schedule start, 1st of month), `end_date` (optional target completion month),
  `monthly_contribution` (optional — "save whatever you can"), `anchor_date` (start of the
  current schedule leg).
- **`goal_yields`** (`0035`): yield. `origin_redeem_transaction_id` distinguishes an
  **informed yield** (`NULL`) from a **yield recognized inside a redeem** (FK `ON DELETE
  CASCADE` to that `REDEEM`).
- **`transactions.goal_id`** (`0035`, `ON DELETE SET NULL`): links a `RESERVE`/`REDEEM` to
  the goal. Deleting the goal leaves the real money history intact, just drops the link.
- **`currentBalance` is never a column**: `Σ RESERVE − Σ REDEEM + Σ goal_yields`, always
  computed (`computeGoalBalance` / `getGoals`).

**`RESERVE` / `REDEEM` transaction types** (`0034`): real money leaving/entering a **CASH/BANK**
account (never a card — checked server-side from the account's `type`), but **not** income or
expense — money changing pockets, like `TRANSFER`. Analytics filter `type in
('INCOME','EXPENSE')`, so they're excluded automatically. `getAccountBalance` (CASH/BANK)
sums every transaction by origin/destination without looking at `type`, so `RESERVE` reduces
and `REDEEM` raises the account balance with no new code. Consequence: the dashboard's "Saldo
total nas contas" already excludes money set aside; the set-aside total shows as a sub-line
(`FinancialSummaryDTO.reservedTotal`).

## Yield — always INCOME, recognized at one of two moments

Goal yield is **new money** and counts as INCOME, under the existing `is_system` category
**"Rendimentos"** ("cofrinho rende igual conta, só separado" — no new category). It's **not**
a real `transactions` row — it lives in `goal_yields` and enters the dashboard as **synthetic
INCOME** under "Rendimentos" (`fetchPeriodEntries`, via cached `getRendimentosCategory`),
exactly like "Compras retroativas". Appears in the income donut, RECEITAS total, monthly
evolution. **Not** in the Explorador de Lançamentos (an informed yield never would be).
Guards: income side only, skips `uncategorizedOnly`/subcategory, excluded under an account
filter.

- **"Informar rendimento"** (`registerGoalYield`): the user types the goal's current real
  balance; the delta over the computed balance becomes a `goal_yields`
  (`origin_redeem_transaction_id = NULL`). Same UX as `accounts.service#registerYield`.
  Positive delta only in v1 — a downward correction is done by editing the goal.
- **At redeem** (`redeemGoal`): the `REDEEM` is always the **full amount withdrawn**. If
  `amount > book balance` (yield never informed), the excess becomes a `goal_yields` dated on
  the redeem day, `origin_redeem_transaction_id` = the `REDEEM`. (If yield had been informed
  along the way, the book balance would already be right and there'd be no excess — no double
  counting.)

## Redeem — category and reason

`REDEEM` carries one of two `is_system` **INCOME** categories (`0036`), auto-picked by balance
vs. target and overridable by a **dedicated 2-option toggle** in the dialog (never
`CategorySelect`):

- **"Resgate de Meta Concluída"** — the balance had reached `goal_target`.
- **"Resgate de Meta Antecipado"** — the balance was below target (the "I had to dip into
  savings" signal, in the spirit of `Ajuste`).

INCOME-typed, but irrelevant to analytics (`REDEEM` is excluded by `type`). The category is a
pure label + a `/transactions` filter handle. **Partial / total / over-redeem all free** —
the user can withdraw any time, even below target, even more than what's saved (the excess is
recognized yield).

## Schedule (ahead / behind) and "Recalcular"

Follows the `INSTALLMENT_PLAN.scheduleOffset` pattern (`0032`), always anchored to today.
`goals.service.ts#scheduleFor`:

- `anchorBalance` = the goal's balance from entries with `date <= anchor_date` — computed
  live from the immutable ledger, so a rebase never needs to store a value snapshot.
- `monthsElapsed = max(0, monthsBetween(anchorMonth, currentMonth))`.
- `expectedByNow = min(anchorBalance + monthly_contribution × monthsElapsed, goal_target)`.
- `scheduleOffsetMonths = round((currentBalance − expectedByNow) / monthly_contribution)` —
  `> 0` ahead, `< 0` behind, `0` on track. Only when `monthly_contribution` exists and the
  goal isn't reached.
- `status`: `REACHED` / `AHEAD` / `ON_TRACK` / `BEHIND` / `NO_SCHEDULE` (no
  `monthly_contribution` — the goal is just a progress tracker, no ahead/behind badge).
- `projectedCompletionMonth` = `ceil((goal_target − currentBalance) / monthly_contribution)`
  months out.

**"Recalcular"** (`updateGoal` with `rebase: true`, or any `end_date` edit): `anchor_date =
today` and, if no explicit `monthly_contribution` was passed, it's rewritten as
`(goal_target − current balance) / months left to end_date`. **The ledger is never touched** —
"how much is done" is always the balance at `anchor_date`. There's no separate "X was
contribution, Y was yield" track: the ledger *is* that track (`Σ RESERVE` = principal, `Σ
goal_yields` = recognized yield, both immutable). This is also why **deleting a wrong entry
is a safe hard delete** — no derived value is stored, everything recomputes.

## Target, contribution, deadline — two define the third

`goal_target` always required. `monthly_contribution` and `end_date` optional. If `end_date`
is set and `monthly_contribution` isn't, the service computes the contribution =
`(goal_target − initial reserve) / months`; `GoalFormDialog` also shows this live (client-side)
with a "use" button. An optional initial reserve on the create form = a first real `RESERVE`
from an account, dated at `start_competence` (so it lands in `anchorBalance`, not as a later
contribution).

## Deletion

- **`deleteGoal`** — hard delete. `goal_yields` cascade; `RESERVE`/`REDEEM` survive with
  `goal_id = NULL` (real money moved). Same philosophy as `deleteReservoir`.
- **`deleteGoalEntry`** (a `RESERVE`/`REDEEM`) — hard delete; the account balance recomputes;
  a `goal_yields` recognized inside a deleted `REDEEM` cascades. To fix a **typo**, **edit**
  (`updateGoalEntry` — value/date/account/description, propagates to `transactions`), don't
  delete. Editing the *value* of a `REDEEM` that generated recognized yield does not
  recompute that yield — delete and redo instead.
- **`deleteGoalYield`** — only an **informed** yield (`origin_redeem_transaction_id IS NULL`);
  a recognized one is deleted by deleting its redeem.
- `RESERVE`/`REDEEM` in the Explorador de Lançamentos / `/transactions` are **read-only**
  ("Edite pela tela de Metas"), like card installments — `EditableCategoryCell` shows a fixed
  label ("Aporte para meta" / "Resgate de meta").

## Dashboard

- **"Metas" block** (`GoalsOverview` / `getGoalsOverview`): a compact donut + status badge
  per goal. Hidden under a category filter (like the "Despesas de {mês}" card).
- **Evolução mensal** gets a 3rd bar "Guardado (metas)" = the month's **flow** (`Σ RESERVE −
  Σ REDEEM` dated in the month, `MonthlyEvolutionDTO.reserved`) — same unit as the other
  bars, not cumulative. Only renders if some month has flow `> 0`.
- **Cor de Metas — padronizada em azul `--color-accent-500`** (2026-09-07). Toda
  representação de "guardado em meta" usa esse azul: o donut de cada meta (bloco "Metas" do
  dashboard **e** `/goals`), a barra do gráfico "Acumulado guardado", e a barra "Guardado
  (metas)" da Evolução mensal (barra + rótulo de valor). "Falta" continua `--color-divider`
  (cinza); a linha "Alvo total" do "Acumulado guardado" é âmbar `--color-warning-500` pra não
  se confundir com a barra azul. Antes os donuts/acumulado usavam verde
  (`--color-success-500`) — conflitava com a cor de receita e não era consistente entre as
  telas. A barra de Metas nunca foi roxa no código (era `--color-accent`); o texto de ajuda
  que dizia "roxa" foi corrigido pra "azul".
- **Evolução mensal — janela e leitura dos valores** (`monthly-chart.tsx`, revisto
  2026-09-07): janela de **6 meses** (2 atrás + o mês visualizado + 3 à frente). Os valores de
  cada mês são desenhados **em cima das barras** (bloco de 3 linhas — receita verde / despesa
  vermelha / Metas azul — um por mês, centralizado na banda, na margem superior do gráfico), com
  **fonte responsiva**: derivada da largura de cada banda mensal (piso ~7,5px no celular, teto
  13px no desktop) via `ResizeObserver` no container — o número mais largo sempre cabe na coluna
  do seu mês. Abaixo do gráfico, um botão **"Exibir lista" / "Ocultar lista"** revela a mesma
  informação numa tabela de valores exatos (`R$` completo). Nenhum dado novo — só apresentação;
  o serviço `getMonthlyEvolution` continua agnóstico ao tamanho da janela.
- **Saldo card** gets a sub-line "R$ X guardado em metas" (`FinancialSummaryDTO.reservedTotal`
  = Σ balance of every active goal; global, not scoped by the account filter).
- **`/goals`**: an "Acumulado guardado" chart (`getGoalAccumulation` — total saved at the end
  of each of the last 13 months + a reference line at the sum of targets) + one card per goal
  (donut, badges, Aportar/Rendimento/Resgatar/Recalcular, ledger list).

## Future vision (not implemented)

Long-term goal: predictability with compound interest (project the curve, compare projected
vs. real, a contribution calculator that solves PMT given target + rate). The v1 schema
doesn't block it — phase 2 only adds an optional `expected_annual_rate` on `goals` and a
projection line on the accumulation chart.

---

# Debts

Types: `PAYABLE` (owed by the user) / `RECEIVABLE` (owed to the user). `debts.initial_balance`
seeds the start; `remainingBalance` is **never a column** — always `initial_balance +
SUM(debt_transactions.amount)`, computed in the service.

`debt_transactions` is the ledger: `amount` positive = the debt grew; negative = a payment
reduced it.

**`linked_transaction_id` is optional in both directions**:
- Real money in/out of a tracked account → a `transactions` row is created and linked
  (mirrors `TRANSFER` semantics conceptually — money moves but isn't INCOME/EXPENSE, it's a
  loan).
- A third party pays a bill directly on the user's behalf → only the `debt_transactions`
  entry, no `transactions` row.

Paying a debt with the user's own money **always** creates a linked transaction. Debts never
affect dashboard totals directly — only their linked transactions do.

- **Optional opening money movement (PERSONAL, create form only).** `DebtFormDialog`
  ("Nova dívida pessoal") has a "Movimentar uma conta agora" toggle: when on, the debt's
  opening amount also moves real money through a chosen CASH/BANK account. `createDebt` then
  stores `initial_balance = 0` and posts the opening amount as a linked `debt_transactions`
  "increase" entry (description `"Abertura da dívida {agent}"`, via `addDebtTransaction`) —
  **not** as the seed `initial_balance`, since `remainingBalance` counts both and would
  double it. `addDebtTransaction` picks the linked transaction's type from `side`: `PAYABLE`
  (borrowed) → INCOME into the account; `RECEIVABLE` (lent) → EXPENSE out of it. The toggle
  is absent in edit mode and on `/overdue-bills` / `/installment-plans` (those pages don't
  pass `accounts`). `createDebtAction` revalidates `/dashboard` + `/accounts` for this case.
- **Default description** (when blank): `"Movimentação da dívida {agent}"`, on the ledger row
  and its linked transaction; `DebtTransactionDialog` also pre-fills it.
- **Settling to zero is an automatic soft delete.** `addDebtTransaction` recomputes the real
  balance post-insert; `<= 0` → `active = false`, the debt drops out of `getDebts()`.
  Overpaying is intentional (interest the creditor folded in), not an error — it still zeroes
  the debt, leaving the extra as the transaction's real value. `DebtTransactionDialog` warns
  before submitting such a payment and requires a second "Confirmar quitação" click. The
  decision is server-side from the real post-insert balance.
- **Pie charts**: "Dívidas a pagar" / "Dívidas a receber", one per `side`, active debts by
  remaining balance. A side's pie is omitted entirely when it has no positive-balance debt —
  no empty/placeholder chart.
- **Default category** (`debts.default_category_id`, migration `0015`): set at registration,
  typed to whichever direction a *payment* produces (`EXPENSE` for `PAYABLE`, `INCOME` for
  `RECEIVABLE`). `DebtTransactionDialog` pre-fills it **only in `mode="payment"`** (never
  `"increase"`, which produces the opposite type). Always overridable. Server-side,
  `addDebtTransaction` falls back to it only when `categoryId` is omitted **and** the entry
  is a reduction. `RESTRICT` FK, wired into the guided category-deletion flow
  (`CategoryUsageDTO.debtsCount`), special-cased (column is `default_category_id`, no
  subcategory concept).
- **The debt and its ledger entries are editable/deletable.**
  - `updateDebt`: agent, side, initial balance, default category — all freely editable.
    Changing `side` doesn't touch existing entries' history, only which type future entries
    use.
  - `DeleteDebtButton` → `deactivateDebt` directly (no ledger entry) — for a forgiven /
    given-up-on debt.
  - `updateDebtTransaction` propagates amount/date/description/category onto the linked
    `transactions` row when one exists. **Can never flip an entry's direction** — the service
    rejects a `Math.sign` mismatch. `deleteDebtTransaction` deletes the linked row too. Both
    recompute the balance and reapply the settle-to-zero auto-deactivation.
  - `debt_transactions.date` (migration `0016`) — before this the date picker was silently
    discarded for an unlinked entry.

## Subtypes — `debts.kind` (migration `0021`)

- **`PERSONAL`** (default, preserves every existing debt's behavior) — a loan between people.
  Any direction. **Never affects the dashboard.**
- **`OVERDUE_BILL`** — a day-to-day bill (water, power, rent) left unpaid. Always `PAYABLE`
  in practice (the form locks/hides the direction). **Always projects to the dashboard** (via
  the "Despesas de {mês}" card).
- **`INSTALLMENT_PLAN`** — an installment purchase outside a card (boleto, store financing) or
  an informal "no boca a boca" agreement with a monthly amount. Always `PAYABLE`, also
  projects. Extra fields, required only for this kind (validated in
  `src/lib/validations/debts.ts`, not a DB `CHECK`): `monthlyAmount`, `dueDay` (1-28),
  `startCompetence` (migration `0032`).

### `INSTALLMENT_PLAN` — competence and ahead/behind

- **`debts.start_competence`** (migration `0032`, a month, 1st day) — the competence month
  from which the plan starts counting. Nullable in the DB, required in zod for this kind.
  Freely editable after creation. Backfill = the month of `created_at`.
- **Automatic oldest-first payment allocation** (no per-payment competence picker, no new
  column). Exactly the `currentMonthPaidAmount` heuristic: `total paid ÷ monthlyAmount` (in
  integer cents) = number of competences covered, from `startCompetence`. Only payments count
  (`amount < 0`); an increase (interest) doesn't "pay" anything, it only extends how many
  months the plan has. Paying two boletos today covers the next two competences and **carries
  credit forward** — nothing is removed (unlike the card "Antecipar parcelas").
- **`DebtDTO.paidThroughCompetence`** ("YYYY-MM" or absent) — the last competence covered =
  `startCompetence + (competencesCovered − 1)` months. A heuristic — a payment meant to clear
  a specific future month still shows as covering the oldest open competence first.
- **`DebtDTO.scheduleOffset`** (signed months) = `competencesCovered − expected`, where
  `expected` = how many installments *should* be paid by today (`monthsBetween(startCompetence,
  currentMonth) + 1`), capped at the plan's total installment count
  (`ceil((initial_balance + Σ increases) / monthlyAmount)`). `> 0` ahead, `< 0` behind, `0`
  on track. Anchored to today.
- Badge on `/installment-plans` (`debt-card.tsx#InstallmentScheduleBadges`): "Adiantado N
  meses" / "Atrasado N meses" / "Em dia" + "Vence dia {dueDay}"; below the "{monthlyAmount}/mês
  combinado": "Pago até {mês}" or "Nenhuma parcela paga ainda".
- **Dashboard**: `getCurrentMonthObligations`/`fetchUnpaidObligationEntries` gate an
  `INSTALLMENT_PLAN` obligation **by competence** — it appears for viewed month `M` only when
  `M >= startCompetence` **and** `M` isn't covered (`!(paidThroughCompetence && M <=
  paidThroughCompetence)`). Correct for any browsed month. `OVERDUE_BILL` (no competence
  concept) is always open. The item's value is the full `monthlyAmount` (no partial-carry
  subtraction — the progress detail lives in "Pago até {mês}").
- `paidThisMonth` is still computed and in the DTO but no UI uses it anymore.

### Separate screens per `kind`

The three `kind` values each have their own route, sidebar item, and dedicated form.
**Presentation only — no domain rule changed** (service, DTOs, validations, ledger pipeline,
dashboard projection are identical).

- **`/debts`** — "Dívidas Pessoais", `kind = PERSONAL`. Keeps `DebtSideFilter` (Todas / A
  pagar / A receber) and the two pies (only `PERSONAL` goes both directions).
- **`/overdue-bills`** — "Contas em Atraso", `kind = OVERDUE_BILL`. No side filter, one pie.
- **`/installment-plans`** — "Parcelamento Programado", `kind = INSTALLMENT_PLAN`. No side
  filter; the form shows `monthlyAmount`/`dueDay`/`startCompetence`.

`DebtFormDialog` has a `kind` prop (fixed by the screen in create mode, from `debt.kind` in
edit) and **no kind selector** — changing a debt's kind via UI is no longer possible. Shared
`src/features/debts/components/`: `debts-view.tsx` (async — filters `getDebts()` by kind +
optional side, renders charts + list), `debt-card.tsx` (async — one card, fetches its own
`getDebtTransactions`). `DebtsCharts` has `payableTitle`/`receivableTitle` props.
`revalidateDebtPaths()` covers all three routes.

### Interest calculator

`DebtTransactionDialog`, in `mode="increase"` only (never editing an existing entry), has an
optional "Calcular juros (%)": the user types a percentage, the system fills the Value field
with `current balance × (percentage / 100)` (`roundMoney`) — still freely editable, never a
reactive bidirectional pair. Works for any debt (the user decided it also serves a `PERSONAL`
debt with interest agreed between the parties).

---

# Dashboard obligations projection

**"Despesas de {mês}" card** — `MonthObligationsCard` /
`dashboard.service.ts#getCurrentMonthObligations(month?)`. A donut (`total` big in the
center) + a list of what's still unpaid, each row with a "Pagar" button.

- **Follows the dashboard's viewed month** (`getCurrentMonthObligations(monthKey(filters.periodEnd))`);
  no arg falls back to today's real month.
- **`total` = `paidTotal` + `remainingTotal`** = "the month's realized expenses + what's
  still to pay". Reconciles with the DESPESAS summary card (competence basis) **plus** the
  month's unpaid fixed expenses / scheduled debts (which DESPESAS doesn't count until they
  become a transaction). Center shows `total` + sub "`{remainingTotal}` a pagar".
- **Card counted by competence** (not the outstanding invoice balance): per card,
  `getCardSummary(card, viewedMonth).currentMonthInvoice` and `currentMonthPaidAmount`. The
  "Fatura {cartão}" slice/row = `currentMonthInvoice − currentMonthPaidAmount` (when `> 0`);
  the paid part goes into `paidTotal`.
- **`paidTotal`** = Σ `transactions` `EXPENSE` dated in the month + Σ `currentMonthPaidAmount`
  per card. **`CREDIT_CARD_PAYMENT` is NOT summed here** — it would double against the card's
  competence figure (and a payment made this month usually settles a *prior* month's invoice).
- **List** (unpaid items only, "Pago" slice stays donut-only): card invoices
  (`currentMonthInvoice − currentMonthPaidAmount > 0`); each fixed expense `!isPaidThisMonth`
  (`plannedAmount`); each `PAYABLE` `OVERDUE_BILL` (`remainingBalance`, badge "Atrasada") /
  `INSTALLMENT_PLAN` whose viewed-month competence isn't covered (`monthlyAmount`). Sorted by
  due day (no-`dueDay` `OVERDUE_BILL` first, then ascending `dueDay`) in the component;
  `getCurrentMonthObligations` returns `items` by descending value (the donut's order). Each
  row opens the right dialog (`PaymentFormDialog` / `PayFixedExpenseDialog` /
  `DebtTransactionDialog` in `mode="payment"`). An `INSTALLMENT_PLAN` row that is behind also shows
  "N parcelas em aberto (contando a deste mês) · R$ X" (`overdueInstallments`/`openAmount`) —
  informational only; the item's value and the donut stay one installment.
- **No double counting**: a fixed expense paid via bank → in "Pago" (it's EXPENSE), out of
  the items list; paid via card → not EXPENSE, out of items, into the card invoice by the
  installment's competence; a partial invoice payment → paid part into `paidTotal`, the
  "Fatura" slice shows only the rest; a third-party debt payment (no linked transaction) →
  invisible on both sides.
- **`DueBadge` is month-aware**: future month → "Vence dia {dueDay}"; past month →
  "Atrasada"; current month → the `daysUntilDueThisMonth` count.
- **Aggregation is 100% in the service** — `getCurrentMonthObligations` returns `items` +
  `paidTotal`/`remainingTotal`/`total` ready, no `reduce()` in the component. Self-contained
  (does its own account / `getCardSummary` / fixed-expense / debt / transaction fetches).
- **Hidden entirely when a category/subcategory/`uncategorizedOnly` filter is active** — it
  lists whole-month commitments that aren't category-scoped.
- **Inherited caveat**: a fixed expense paid via a card whose invoice already closed has the
  installment in *next* month's competence, so `isPaidThisMonth` for the due month stays
  `false` and the item stays "Atrasada" — see `DOC/HISTORY.md` → "Found, not fixed".

**`getDefaultDashboardMonth()`** — mirrors `getDefaultCardsMonth()`: without `?month=`, if
`getCurrentMonthObligations(todayMonth).remainingTotal === 0` **and**
`getCurrentMonthObligations(nextMonth).total > 0`, opens on next month; else today's month.
`DashboardFilters` receives the resolved month as a prop and falls back to it.

---

# Budgets

**A budget is perpetual** (migration `0045`, user's decision 2026-12-20): each `budgets` row is
a competence window `start_competence` → `end_competence` (`NULL` = em diante), like
`fixed_expenses`. A row is in effect in month M when `active AND start <= M AND (end IS NULL OR end
>= M)`; at most one active row per (user, category, subcategory) per month (`EXCLUDE` constraint).
**"Não pode editar o passado"**: every change applies from the month open on screen (M) on —
editing the amount of a row that started before M closes it at M−1 and inserts a new row from M
to the old row's end; deleting closes it at M−1 (or deactivates it, if it started in M). A row
that starts in M is just updated/deactivated in place. The UI shows "desde {mês}" on each budget.

- Never generates a transaction. Purely informational.
- `actualAmount` = real sum of that category's `transactions` + `card_installments` in the
  month.
- `status = EXCEEDED` when `actualAmount > plannedAmount`. Alerts only, never blocks.

## Which months can be planned

- **The current real month and any later month** are plannable; a change there applies from
  that month on (and stops at the next row the same line already has further ahead).
- **Every earlier month is read-only history** — browsable via the shared `MonthNav`
  (`assertEditableBudgetMonth` refuses it server-side too).
- There is no cloning anymore — a budget simply keeps going.
- A budget covers many months, so its floor (below) is the **max** over its whole window
  (`getBudgetFloorOverWindow`), not just the first month.

## Category ceilings are never computed — only ever real or absent

A category's `plannedAmount` is always either a real, explicitly-set row, or **no
category-level number at all** — never an implicit "sum of its subcategories". The implicit
sum was rejected because a category's `actualAmount` already covers *everything* under it,
tracked or not — an implicit sum would only reflect *tracked* subcategories, so an untracked
expense would look like it blew a budget the user never set (a false alert).

- A category with **no** active row has no ceiling and no alert at that level. Anything spent
  in an *unbudgeted* subcategory under it is invisible to the budget system. Budgeting is
  opt-in per line.
- A category *with* an active row gets its usual `actualAmount` vs. `plannedAmount`. Because
  `actualAmount` already includes untracked subcategories, this gives two severities for
  free: the category's own `EXCEEDED` is a *soft* signal (total category spend passed the
  ceiling); a subcategory's own `EXCEEDED` is a *sharper* one (spend specifically tracked
  under it passed its own number). Both non-blocking.

## Budget hierarchy — category vs. subcategory, and the fixed-expense floor

(`src/services/_shared.ts`.) A fixed expense is functionally a *committed, non-negotiable
slice* of what a category may spend — a category's budget can't be smaller than the fixed
expenses already registered under it.

- A budget is set at the **category** level (`subcategory_id IS NULL`) or the **subcategory**
  level, nested:
  - a category's amount must be `>=` (Σ every subcategory budget under it *for the same
    month*) + (Σ every fixed expense attached directly to the category);
  - a subcategory's amount must be `>=` Σ fixed expenses on that subcategory.
  The gap between a category budget and its subcategory-budget sum is *unallocated* headroom.
- **Lowering a budget below its committed children is a HARD BLOCK, not a warning** —
  deliberately inconsistent with the credit-limit soft-enforce pattern: a budget that
  contradicts its own committed children is simply wrong. The save fails with a validation
  error naming the floor. (`getBudgetFloor` / `getBudgetFloorAction` also surfaces the floor
  as the input's `min` + a pre-submit check, so it isn't only a post-submit error.)
- **A fixed expense attached directly to a category (no subcategory)** still
  auto-creates/raises **that category's** row at the sum of its committed fixed expenses,
  with a notice, never a block. Scoped to the current month always + next month if a budget
  already exists at that same level there. Raising follows the same "from this month on" split
  (the old amount stays in the earlier months).
- **A fixed expense attached to a *subcategory*** only ever raises/creates **the
  subcategory's** row — never the category's (creating one when no category budget exists
  must not conjure a number the user never set). The category is only ever touched afterward
  via `deactivateCategoryBudgetIfOverCommitted` — **erase, never raise/create**. Four cases,
  all through the shared `reconcileBudgetFloors` codepath (fixed-expense saves +
  subcategory-budget saves):
  1. Neither has a row → the subcategory row is created at the floor; the category is left
     alone.
  2. Subcategory has a row, category doesn't → the subcategory row is raised only if the
     floor exceeds it; the category still isn't created.
  3. Both have rows → the subcategory row is raised as needed, then the category row is
     re-checked: kept if it still has real headroom over the (possibly just-raised)
     subcategory-budget sum; **deactivated with a notice** if the sum has reached *or*
     exceeded it (exact fill counts).
  4. Category has a row, subcategory doesn't → the subcategory row is created at the floor,
     then the same category re-check as case 3.
- **Saving a subcategory budget — or raising one via a subcategory-level fixed expense —
  never raises or creates the parent category's row.** `deactivateCategoryBudgetIfOverCommitted`
  replaces raising with erasing: if the new subcategory total reaches *or* exceeds the
  category's existing explicit row, that row is ended from that month on with a notice (earlier
  months keep it) — the category goes back to having no number of its own. Re-creating one afterward must still be `>=` the
  subcategory sum. **A category with direct fixed expenses is never auto-deactivated** — its
  floor can't be silently orphaned.
- **A budget row that's the committed floor for one or more fixed expenses can never be
  deleted, only raised.** Enforced in `deactivateBudget` server-side (every entry point:
  the single-row trash icon, and the tree editor's blank-field shortcut). The UI also hides
  the trash icon on any row with fixed expenses nested under it.

## Tree display and the tree editor

- `src/features/budgets/components/budget-tree.tsx`: a category with an active row renders
  nested (category box + subcategory boxes). A category with **no** active row and exactly
  one budgeted subcategory merges into a single box "Categoria · Subcategoria". Two or more
  subcategories with no category row render as a bare category-name divider above each
  subcategory's standalone box.
- **"Planejar orçamentos"** (`budget-tree-editor.tsx`, reusing the onboarding tree-picker's
  pattern; `BudgetTreeFields` shared with the onboarding budget step): an amount input per
  category/subcategory row, a whole tree in one screen. Category rows save before subcategory
  rows in the same submission (so a category's ceiling exists before its children are checked
  against it).
- **The tree editor doubles as a bulk-delete tool** — clearing a field that has a budget
  deactivates that row, through the exact same guards (a blank field on a row with fixed
  expenses attached fails with an inline error).

## Single unified `/budgets` page

One list — the tree — and two creation buttons: "Novo orçamento" (category/subcategory,
month-scoped, gated to the editable window) and "Nova despesa programada" (always available —
these are perpetual, not month-owned). Each fixed expense's row inside the tree carries its
own actions (pay / edit / delete) via `BudgetTree`'s `renderFixedExpenseActions` prop (the
dashboard panel shares `BudgetTree` read-only, passing no action slots).

- **The payment icon is always visible, paid or not.** `PayFixedExpenseDialog` branches on
  `expense.isPaidThisMonth`: unpaid → the account/amount/date form; paid → a plain-text
  summary (`"{nome} pago no valor de {valor} no dia {data}"`) with "OK" and "Cancelar
  pagamento". "Cancelar pagamento" → `cancelFixedExpensePayment(fixedExpenseId, month)`,
  which deletes whichever real record(s) made that month's `isPaidThisMonth` true (linked
  `transactions` row for CASH/BANK, linked `card_purchases` for CREDIT_CARD), **scoped
  strictly to the viewed month**. `FixedExpenseDTO.paidDate` carries the summary's date.
- **A fixed expense's bar inside the tree uses `actualAmount`** (real linked transactions,
  0 when unpaid), **not** the `projectedAmount` placeholder — inside the tree a full bar must
  mean *paid*.
- **`/budgets` also renders the month's transactions at the bottom** via the shared
  `TransactionExplorer` (`getTransactionsFiltered({ periodStart, periodEnd })`, unfiltered by
  category), regardless of whether the month is editable.

## Onboarding hook

Right after a first-time signup confirms the wallet balance and picks starter categories,
`completeOnboarding` redirects to `/onboarding/budget` (outside the `(app)` layout, no nav
chrome) instead of straight to the dashboard. Skipping it is a valid no-op — the only trace
is the dashboard budgets panel showing a "Criar orçamento" CTA. Re-imports from Settings
(`isFirstTime = false`) never trigger this step.

---

# Fixed Expenses (recurring) — displayed as "Despesas Programadas"

**Display-only rename** — route (`/budgets`, no dedicated route), tables (`fixed_expenses`,
`fixed_expense_amount_history`), service, DTOs (`FixedExpenseDTO`) unchanged. Search the
codebase for `fixed_expense`.

Functionally a **specialized, committed slice of a Budget** for genuinely fixed recurring
bills — `fixed_expenses.amount`, `due_day`, optional `default_account_id`. See "Budget
hierarchy" for how the floor interacts with budgets.

- Before this month's real payment is registered, the dashboard shows the **planned amount as
  a placeholder** (`projectedAmount = plannedAmount`).
- Once a real `transactions` row is registered and linked via `fixed_expense_id`, the
  dashboard switches to the **real value** (`projectedAmount = actualAmount`) — avoids
  double-counting placeholder + real transaction. This same transaction feeds the parent
  budget's `actualAmount`.
- Real `>` planned → shows the larger number + an `EXCEEDED` alert.
- **Exception**: inside the budget tree, the progress bar uses `actualAmount` directly (a
  full bar there means "paid").
- **Long-term unpaid/overdue fixed expenses are out of automatic scope** — the intended path
  is a manual `Debt` entry.
- Never self-generates a transaction. Default "Registrar pagamento" description:
  `"Pagamento — {nome}"`.

## Paying — every account type, including `CREDIT_CARD`

`payFixedExpense` (`fixed-expenses.service.ts`) decides from the **account's own `type`, read
server-side, never from client input**:
- `CASH`/`BANK` → a plain `EXPENSE` transaction linked via `fixed_expense_id`.
- `CREDIT_CARD` → a **1x `card_purchases` row**, also linked via `card_purchases.fixed_expense_id`
  (migration `0012`) — flows through the normal `card_purchases` → `card_installments`
  pipeline. Competence is derived the normal way (a fixed expense paid on the 20th against a
  card closing on the 15th lands in the *next* competence month).

`getFixedExpenses`'s `actualAmount` sums both linked `transactions` (by `date`) and linked
`card_installments` (by `competence`, never `purchase_date`). Both pickers use the shared
`AccountSelect` (grouped `CASH → BANK → CREDIT_CARD` with the type icon — a bank account and a
card can share a name, the icon is what tells them apart).

## Value history — `fixed_expense_amount_history` (migration `0023`)

`fixed_expenses.amount` is a **cache of the latest value only** — used where "the current
value" suffices (pre-filling the edit form; the budget floor in `_shared.ts`, which only
looks at the current/next month). The real per-month value comes from
`fixed_expense_amount_history` (`{fixed_expense_id, amount, effective_from}`, unique per
`(fixed_expense_id, effective_from)`).

- `createFixedExpense` writes the first history row at `effective_from = '1970-01-01'`
  ("since forever").
- `updateFixedExpense`, when `amount` changes, upserts a new row at `effective_from =` **the
  current real month** — never a past month, never asked. The form shows a notice ("Vale a
  partir de {mês atual} — meses anteriores mantêm o valor de antes"). Future months beyond
  the current one also show the new value.
- `getFixedExpenses(month)` — callable for any month, including past — resolves
  `plannedAmount` from the history row with the most recent `effective_from <= month`. This
  is why editing rent R$1500 → R$2000 never rewrites a past month's planned-vs-actual.

## Competence window — `start_competence` / `end_competence` (migration `0026`)

- `start_competence` (required, backfilled `'1970-01-01'`) / `end_competence` (optional, `NULL`
  = still active). Both a competence month ("YYYY-MM" client, 1st day DB). `CHECK
  (end_competence IS NULL OR end_competence >= start_competence)`.
- `getFixedExpenses(month)` only returns a fixed expense whose `start_competence <= month <=
  (end_competence or infinity)` — outside the window it doesn't appear in that month's budget
  tree **and doesn't impose a floor** (`_shared.ts` floor functions gained the same filter;
  `getSubcategoryBudgetFloor` gained a `month` parameter it didn't have before).
- **"Fim" is a direct month picker** (`<input type="month">`), never auto-computed from a
  cancellation date — an explicit user choice. A hint text explains the reasoning
  (cancellation day vs. due day) to help the user pick the right month.
- **No extra blocking anywhere** — an out-of-window expense simply doesn't appear in that
  month's UI, so there's no path to try to pay something that "isn't there".
- `start_competence`/`end_competence` are freely editable after creation (unlike `amount`,
  they're not a protected monetary value — just "since when this counts").
- **Why `fixed_expense_amount_history` still exists alongside this**: the window answers
  "does the expense exist this month?" (existence); the history answers "how much did it cost
  this month, given it existed?" (amount). Different questions, no overlap. Deleting and
  recreating the expense loses the trace regardless — the history serves the case where the
  user *keeps* the same expense and only adjusts its value over time.

## Deletion — hard delete, no `active` (migration `0028`)

`fixed_expenses` is the **only table in the Budget/Fixed-Expense domain without the `active`
convention.** `deleteFixedExpense` (renamed from `deactivateFixedExpense`) runs a real
`DELETE`. This never touches the linked transaction/purchase —
`transactions.fixed_expense_id`/`card_purchases.fixed_expense_id` were always `ON DELETE SET
NULL`, so the `DELETE` just clears the link, leaving the real record intact and available to
re-link (via `getUnlinkedExpenseCandidates`/`linkExistingTransaction`).
`fixed_expense_amount_history` cascades (`ON DELETE CASCADE`).

(Different from `budgets`, which keeps soft-delete because a budget row can be a fixed
expense's floor and must stay recoverable; different from `reservoirs`' hard delete, which
happened for a different reason.)

## "Isento este mês" (migration `0043`)

Some fixed expenses are waived in a given month for reasons that can't become a rule (Unimed
waives a boleto every X months for on-time payers; a card's annual fee is waived above a spend
threshold). `PayFixedExpenseDialog` has an **"Isento este mês"** switch (same switch pattern as
the report's "Incluir despesas previstas") + an **optional** free-text reason.

- `exemptFixedExpense` inserts a **real `transactions` row with `amount = 0`**, `type = EXPENSE`,
  `is_exempt = true`, linked via `fixed_expense_id`, **no account** (no money moved), category of
  the fixed expense, dated on its due day inside the exempted month. Description `"Isento —
  {nome}"` or `"Isento — {nome}: {motivo}"`.
- The month counts as settled: `isPaidThisMonth = true`, `isExemptThisMonth = true`,
  `actualAmount = 0` → out of "Despesas de {mês}" and of the dashboard projection. The budget tree
  shows "isento". "Cancelar isenção" = `cancelFixedExpensePayment` (same delete).
- **Zero/negative amounts stay forbidden everywhere else — now enforced in the DB**:
  `CHECK (amount > 0 OR (is_exempt AND amount = 0))`. An exemption is the only zero-value row the
  system ever writes (the user explicitly wanted a linked zero movement as the record, not just a
  flag on the fixed expense). `fixed_expense_id` is deliberately not in the CHECK (it's `ON DELETE
  SET NULL`).
- In the Explorer a zero `EXPENSE` row is the exemption: shown unsigned/neutral, no edit/refund,
  only delete. Excluded from "Já lancei isso manualmente" candidates.

## Link an already-registered payment

`PayFixedExpenseDialog`, in the "not yet paid" state, has a "Já lancei isso manualmente" mode:
instead of creating a payment it lists the user's `EXPENSE` rows with `fixed_expense_id IS
NULL`, filtered by the fixed expense's category when it has one, with a description search.
Choosing one does `UPDATE transactions SET fixed_expense_id = …` and nothing else (the
transaction's value/date/category are untouched). `getUnlinkedExpenseCandidates`/
`linkExistingTransaction`, read/called via Server Action on demand (not pre-loaded). For
recreating a fixed expense deleted by mistake without losing the trace of a payment already
logged.

---

# Receitas Recorrentes (recurring income) — migration `0038`

The mirror of "Despesas Programadas" for **predictable *income*** (salary, allowance, rent
received). A brand-new, deliberately tiny domain: table `recurring_incomes`, service
`recurring-incomes.service.ts`, `RecurringIncomeDTO`, one section on `/budgets`.

**Display name is "Receita Recorrente"**, *not* "Receita Programada" — that label already belongs
to the reservoirs feature (`/reservoirs`). All internal identifiers stay `recurring_incomes` /
`recurring-incomes`.

**It is a template + a monthly checklist, nothing more.**

- **Never projected into any analytic.** Unlike the dashboard's *unpaid-obligation* projection
  for the expense side (a documented break from "Money Reality Rules"), a recurring income is
  **not** emitted by `fetchPeriodEntries`, does **not** appear on any chart, does **not** move
  `getFinancialSummary`. The predictable amount only becomes a real number when the money
  actually arrives — `registerReceipt` creates a plain `INCOME` `transactions` row linked via
  `transactions.recurring_income_id` (migration `0038`, `ON DELETE SET NULL` — same shape as
  `fixed_expense_id` / `goal_id`). This keeps "Money Reality Rules" fully intact for the income
  side and is *simpler* than the expense-side exception.
- **Not a `fixed_expenses` row with a direction.** `fixed_expenses` is entangled with the
  budget-floor machinery (`_shared.ts`); an income row would have to be guarded out of every
  floor function / the tree / the reconcile. A separate isolated table touches none of that.
- `recurring_incomes`: `name`, `amount` (`> 0` — a cache of the current value; **no per-month
  history in v1** — the real per-month value lives in the spawned transaction), `day_of_month`
  (1-28, same range as card closing/due day and `debts.due_day`), `default_account_id`,
  `category_id` (must be an **INCOME** category — asserted in
  `createRecurringIncome`/`updateRecurringIncome`, like `categories.service#createSubcategory`'s
  INCOME-parent guard), `start_competence` / `end_competence` (vigency window — outside it the
  row doesn't show for that month, same rule as `getFixedExpenses`), `active` (soft-delete, like
  `reservoirs`/`budgets`).
- **`category_id` / `default_account_id` are `ON DELETE SET NULL`, NOT `RESTRICT`** — a
  deliberate departure from the `fixed_expenses`/`reservoirs` rule. A recurring income carries no
  history of its own (the history is in the `transactions` it spawns, which keep their own
  category), so orphaning a *default hint* is harmless and not worth wiring into the guided
  category-deletion flow. `getCategoryUsage` / `reassignCategory` are **not** extended for it.
- **`registerReceipt`** reads the account `type` server-side; it must be `CASH`/`BANK` (income
  lands in a real spendable account, never "onto a card"). Default description `"Recebimento —
  {nome}"`; `categoryId` falls back to the template's `category_id`. **`cancelReceipt`** deletes
  the linked `INCOME` transaction(s) dated in the month — the exact mirror of
  `cancelFixedExpensePayment`.
- **`RecurringIncomeDTO.receivedThisMonth` / `receivedAmount` / `receivedDate`** are all derived
  from linked transactions dated in the queried month — never a stored flag. `getRecurringIncomes(month)`
  drives the `/budgets` section's per-row "Registrar recebimento" / "Recebido" state.

---

# Relatórios (saved reports) — migration `0042`

`/reports` lists **saved filters with a name** ("Poker", "Viagem Chile", "Alimentação no ano");
`/reports/[id]` renders that filter as a dashboard over a period. Table `reports`, service
`reports.service.ts`, `ReportDTO`.

- **A report stores only the filter definition, never a figure.** Every number is recomputed on
  open through the *same* `dashboard.service` functions the dashboard uses (`getFinancialSummary`,
  `getMonthlyEvolution`, `getCategoryDistribution`, `getTransactionsFiltered`) — reports are not a
  second aggregation engine.
- **Filters**: period, categories, subcategories, accounts/cards (multi), "descrição contém",
  card basis, include-projections toggle. Empty list = no restriction.
- **Period** (`period_preset`, `resolvePeriodPreset` in `src/lib/utils/date.ts`): `month`,
  `lastMonth`, `last3`/`last6`/`last12` (always include the current month), `year` / `lastYear`
  (calendar years, Jan 1–Dec 31 even mid-year — so future installments of the year show),
  `all` (earliest analytic row → the latest of: last transaction / purchase / installment /
  card credit, the end of the current month, and the last competence of every open
  `INSTALLMENT_PLAN` — so a parcelled debt's remaining installments are inside the period),
  `custom` (each end is either a fixed date or **"Sempre hoje"** — `period_start_today`/
  `period_end_today`, migration `0044`, date column `NULL` — e.g. "01/03/2026 → hoje"). Saving
  requires end >= start as of today; if a moving "hoje" later crosses the fixed end, the period
  collapses onto the fixed date (never inverts).
  **Relative presets are re-resolved on every open** — "últimos 3 meses" keeps meaning that.
- **Card basis — the user's call per report** (`card_basis`): `competence` (default; each
  installment in its invoice month — "o impacto mês a mês", same as the dashboard) or
  `purchase` (each purchase once, full `card_purchases.amount`, on `purchase_date` — "quanto
  aquilo custou"; refunds then count on `refund_date`, retroactive income on the purchase date).
  This is the one place analytics may use `purchase_date`, and only when the user picks it —
  the "competence, never purchase date" rule still holds everywhere else.
- **"Descrição contém"** (`DashboardFilters.descriptionSearch`) — case-insensitive ILIKE on
  `transactions`/`card_purchases`/`card_refunds.description`; projected obligations match on the
  fixed expense's name / debt's agent. Synthetic income with no description ("Compras
  retroativas", goal yields) is dropped while it's set. For trips: categories don't capture a trip
  (its spending spreads across Alimentação/Transporte/…), so period + description is the tool.
- **Projections** (`include_projections`, default on — "igual ao dashboard"): the dashboard's
  unpaid fixed-expense / `INSTALLMENT_PLAN` / `OVERDUE_BILL` projection, but **only for the
  current real month onward** and months whose 1st day is inside the period
  (`getReportProjectionMonths`). Past months are excluded on purpose: on a long report every past
  month a fixed expense wasn't logged would get a placeholder — noise, not a forecast.
- **Ids are `uuid[]` with no FK** (deliberate): a saved filter isn't history, and `RESTRICT`
  would drag reports into the guided category-deletion flow. A deleted id just matches nothing;
  the editor drops unknown ids on the next save.
- **View**: Receitas/Despesas/Resultado cards + a fourth **"Ainda a realizar"** card, shown only
  when part of those totals hasn't happened yet (`getFutureSummary`): entries dated after today
  (future card installments by competence, future-dated transactions) plus every projected unpaid
  obligation, netted (green/red) with "a pagar"/"a receber" lines. It's a slice **already inside**
  the other three totals, never added on top — the user wanted the full period's result unchanged
  and the not-yet-paid part singled out (e.g. a poker debt still owing R$ 1.000).
- **Time charts** (`getReportChartSeries` → `ReportCharts`): leading/trailing months with no data
  at all are **trimmed** (a "Poker" report over "Todo o período" shouldn't draw two years of empty
  bars; empty months *between* data stay — a zero month is information). The series comes in three
  granularities — Mês / Trimestre / Ano, a shared toggle over both charts, shown when there's more
  than 12 months; default = month ≤ 18 months, quarter ≤ 60, else year. Each bar is at least 56px
  wide: past what fits, the chart **scrolls horizontally** and opens scrolled to the most recent
  bars. Aggregation per bucket happens in the service, the toggle only picks a series. Evolução over the period (the "Guardado
  (metas)" bar is zeroed when a category/subcategory/description filter is active — it carries no
  category); "Resultado acumulado" (result bars + running total line);
  expense/income donuts (empty side hidden under a category filter, like the dashboard); Explorer
  (under `purchase` basis one row per purchase, full amount; under `competence` each installment row is dated on its invoice due date — competence month + card `due_day` — not the purchase date, which would repeat N times over a multi-month period; every parcelled row shows "parcela N/total"). Clicking a donut slice sets
  `?categories=` — a temporary drill-down that never changes the saved report.
- Hard delete (`deleteReport`) — nothing references a report.

---

# Money Reality Rules

**Only these affect financial totals**: `transactions`, `card_installments`, `card_payments`
(via their linked transaction), `card_refunds` (counts as INCOME in its `competence` month, and reduces the card's outstanding balance like a payment — see "Estorno" and
"Crédito no Cartão").

**Never affect totals directly**: `reservoirs`/`reservoir_transactions`,
`debts`/`debt_transactions`, `budgets`, `fixed_expenses`, `goals`, `recurring_incomes`. They may
appear in informational panels; only the real transactions they eventually link to move
analytics. (`recurring_incomes` is also **never projected** — unlike unpaid `fixed_expenses`,
which the dashboard expense side does project. See "Receitas Recorrentes".)

`TRANSFER`, `CREDIT_CARD_PAYMENT`, `RESERVE`, `REDEEM` never count as INCOME/EXPENSE — the
queries filter `type in ('INCOME','EXPENSE')`. A `CREDIT_CARD_PAYMENT` carrying `Pagamento de
Cartão`, or a `REDEEM` carrying `Resgate de Meta Concluída`/`Antecipado`, doesn't change this
— the category is a label, the `type` filter excludes the row. `RESERVE`/`REDEEM` do move
CASH/BANK account balances (like `TRANSFER`), just not income/expense totals.

**Goal yields count as INCOME** — `goal_yields` is real earned money, emitted by
`fetchPeriodEntries` as synthetic INCOME under `is_system` "Rendimentos" (no `transactions`
row — same shape as "Compras retroativas").

**One deliberate, documented exception**: the **dashboard's expense side** — the "Despesas
por categoria" donut, the DESPESAS summary card (and therefore Balanço Mensal), and **every
bar** of Evolução mensal — projects each relevant month's **unpaid** `fixed_expenses` and
`PAYABLE` `INSTALLMENT_PLAN` `debts` (by competence) as synthetic EXPENSE entries, matching
the "Despesas de {mês}" card. The donut / DESPESAS card / Balanço project the single viewed
month; **Evolução mensal projects every month of its window** (2 meses atrás + o mês
visualizado + 3 à frente = 6 barras — encolhido de 15 em 2026-09-07) so all bars use the
same calculation and a future bar isn't artificially short for lacking its recurring bills
(changed 2026-09-06 — before, only the viewed-month bar projected). `OVERDUE_BILL` (a one-off
lump, no competence) is projected only into the current real month, never repeated across
bars. Via `dashboard.service.ts#fetchUnpaidObligationEntries` (no `transactions` rows
created), passed through `fetchPeriodEntries`'s `obligationsMonths?: string[]` param — one
month from `getFinancialSummary`/`getCategoryDistribution`, the whole window from
`getMonthlyEvolution`. Does **not** extend to the Explorador de Lançamentos, account
balances, budgets' `actualAmount`, or anything else. Skipped when an account filter is
active, when the `liquid`/`cards` expense-source toggle is set, or in an INCOME-only view;
category/subcategory/`uncategorizedOnly` filters are honored (debts have no subcategory → a
subcategory filter drops them).

---

# Money Precision

`numeric(14,2)` throughout. All arithmetic goes through `src/lib/utils/money.ts`. Installment
rounding remainder always applied to the first installment.

**"Hoje" é sempre o dia no Brasil** (`APP_TIME_ZONE = "America/Sao_Paulo"`): `todayIso()`
(`src/lib/utils/date.ts`) — nunca `new Date().toISOString()`, que é UTC e virava o dia seguinte
das 21h às 23h59. Fuso fixo, não o local do runtime, pra server (UTC) e browser concordarem.

---

# LGPD (basic hygiene)

No LGPD `dado sensível` category (health, biometrics, political/religious/sexual orientation,
etc.) is stored. Financial data is still personal data in the general sense — RLS isolation,
HTTPS, and not storing third-party bank credentials cover the practical risk for a closed
friend group. A proper Terms of Use / Privacy Notice is recommended before the user base
grows beyond close friends; not a substitute for legal review.

---

# Design Goal

The system should let the user answer: Where am I spending the most? How did spending evolve?
Which categories are growing? What changed vs. last month? Designed for financial exploration
and insight, not just bookkeeping.


# Saldo negativo exige confirmação

Uma conta CASH/BANK pode ficar negativa, mas nunca em silêncio (pedido do usuário: um saldo
negativo quase sempre é conta ou valor digitado errado). Toda operação que tira dinheiro de uma
conta — lançamento novo/editado/excluído (inclusive excluir uma receita), pagar/editar fatura,
juros, ajustar saldo, saldo inicial, aporte/edição/exclusão em meta, pagamento/abertura/edição/
exclusão de dívida, pagar despesa programada, desfazer recebimento de receita recorrente,
excluir saque de receita programada — passa por `services/balance-guard.ts` ANTES da primeira
escrita: se alguma conta perdendo dinheiro terminaria abaixo de zero (inclusive uma já negativa
ficando mais negativa), lança `NegativeBalanceError`. A Server Action devolve
`{ negativeBalance: [...] }` (via `withNegativeBalanceGuard`) e o formulário, usando
`useNegativeBalanceGuard()` (`components/providers/negative-balance-confirm.tsx`, montado no
layout `(app)`), mostra o diálogo "A conta vai ficar negativa" com saldo atual → saldo final;
"Salvar mesmo assim" reenvia com `confirmNegative: true`, "Voltar e corrigir" volta ao
formulário sem gravar nada. O limite é zero, não o cheque especial. Cartão de crédito não passa
por aqui (o aviso de limite continua no `AccountCard`). Qualquer operação nova que mova dinheiro
de conta deve usar o guard.
