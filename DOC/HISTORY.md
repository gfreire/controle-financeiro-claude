# Decision & Change History

**This file is NOT auto-loaded by `CLAUDE.md`.** It is the archaeology archive: the dated
chronology of how decisions were reached, the corrections made mid-design, resolved bug
reports, and verbose per-migration prose that used to live in `AI_CONTEXT.md` /
`ARCHITECTURE.md`.

Read a section here only when a current rule in the loaded docs seems arbitrary and you need
to know *why* it is the way it is before changing it — or when a future session wonders
whether something was considered and rejected. The loaded docs (`AI_CONTEXT.md`,
`ARCHITECTURE.md`, `AI_GENERATION_RULES.md`) plus `schema.sql`/`seed.sql` and the migration
files are the source of truth for **current** state; this file only explains the path taken.

Nothing here is required reading to make a change correctly. It exists so that "why is it
like this?" has an answer that isn't "git blame across 200 commits".

---

# Optional opening money movement on a new PERSONAL debt (2026-09-06)

User request: "Dívida pessoal pode opcionalmente ao cadastrar dívida nova retirar ou
adicionar dinheiro a uma conta." So `DebtFormDialog` on `/debts` got a "Movimentar uma conta
agora" toggle (create mode, PERSONAL only) — account picker + date — that opens the debt with
a real linked transaction, the mirror of the Goals form's optional "reserva inicial".

The one design knot was double-counting. `remainingBalance = initial_balance +
Σ debt_transactions.amount`, and a `transactions` row can only be linked to a debt *through* a
`debt_transactions` row (there is no `transactions.debt_id`). So the opening cash movement
*must* be a ledger entry — which means `initial_balance` has to be 0 when the toggle is on,
or the opening amount is counted twice. Chosen: toggle on → `createDebt` stores
`initial_balance = 0` and calls `addDebtTransaction({ amount: +initialBalance,
createLinkedTransaction: true, … })` for an "Abertura da dívida {agent}" entry.
`addDebtTransaction`'s existing side/sign→type logic already produces the right direction
(PAYABLE/borrowed → INCOME in; RECEIVABLE/lent → EXPENSE out), so no new money logic.

Consequence accepted: for such a debt `DebtDTO.originalAmount` (= `initial_balance`) is 0. It
has no UI consumer for PERSONAL (the card shows only `remainingBalance`; the edit form's
"Valor inicial" field would show 0, which is odd but harmless and already true for any debt
whose balance has moved). Adding `transactions.debt_id` to keep `originalAmount` meaningful
was considered and rejected as disproportionate to a small convenience toggle.

Rejected alternative: keep `initial_balance = enteredAmount` and create a bare linked
`transactions` row with no `debt_transactions` entry — leaves an untraceable transaction that
`deleteDebt` (soft delete only) never cleans up, against the codebase's linked-records
discipline.

Not extended to `/overdue-bills` / `/installment-plans` (those pages don't pass `accounts` to
the dialog) or to edit mode. `createDebtAction` now also revalidates `/dashboard` +
`/accounts`. No schema change — reuses `debt_transactions` + `transactions` as-is.

---

# Per-screen help hints — `HelpHint` (2026-08-31)

The page-level `HelpButton` ("?" in every header) is opt-in and easy to never notice — a lay
user rarely clicks the small grey circle. Added `src/components/ui/help-hint.tsx`: a `HelpHint`
that (a) sits on every chart and (planned) the trickier form fields, and (b) **auto-opens once**
on the first visit to a screen, then auto-closes after ~10s (charts) / ~7s (fields).

Decisions along the way:
- **One auto-open per screen visit, not all at once.** The Dashboard has ~5 chart hints; five
  popovers firing together is unreadable on mobile. `HelpTourProvider` (mounted in
  `(app)/layout.tsx`) hands the auto-open "slot" to the first unseen hint that mounts; the rest
  wait for a future visit — a gentle drip. Considered "all at once with auto-close"; rejected as
  worse on a 375px screen.
- **"Seen" is `localStorage` (`help-seen:<id>`), synchronous.** `markSeen` writing before a
  second hint with the same `id` (the two debt pies) runs its own effect is what dedupes them —
  no module-level Set needed (an early version had one; it broke replay-after-reset and was
  removed).
- **Auto-close in a *separate* effect from the auto-open decision.** First cut put the
  `setTimeout` in the decision effect; StrictMode's mount→cleanup→mount ran the cleanup
  (`clearTimeout`) and then bailed the second mount on a ref guard, leaving the popover open
  forever. Split into a decision effect (guarded once) + a timer effect keyed on `armed && open`
  that re-arms cleanly.
- **Any manual interaction disarms the auto-close** — a popover the user opened by tapping the
  "?" stays until they dismiss it.
- Settings gained **"Rever dicas das telas"** (`resetHelpHints()`), clearing every `help-seen:*`
  key so the drip replays.

---

# Receitas Recorrentes (recurring income) — migration 0038 (2026-08-31)

The user has "Despesas Programadas" for fixed *outflows* but re-typed salary/allowance by hand
every month. Added a small mirror feature for predictable *income*.

- **Why a new table, not `fixed_expenses` + a direction column.** `fixed_expenses` is woven
  through the budget-floor logic in `_shared.ts` — an income row would need a `direction = OUT`
  guard in `getCategoryBudgetFloor`, `getSubcategoryBudgetFloor`, `reconcileBudgetFloors`,
  `deactivateCategoryBudgetIfOverCommitted`, `BudgetTreeFields`, and the tree editor. The user
  explicitly wanted "algo simples"; an isolated table touches none of that.
- **Template-only — never projected.** The user's own framing: "o ganho previsível não vai pro
  gráfico até receber de verdade… só deixa mais simples o insert de sempre." So `recurring_incomes`
  is deliberately *not* wired into `fetchPeriodEntries` the way unpaid `fixed_expenses` are
  (that dashboard expense-side projection is a documented exception; this feature does not extend
  it). It's a template + a monthly "Registrar recebimento" button; the money only counts when
  `registerReceipt` writes a real `INCOME` transaction (linked by `transactions.recurring_income_id`).
- **`category_id` / `default_account_id` are `SET NULL`, not `RESTRICT`** — unlike
  `fixed_expenses`/`reservoirs`. A recurring income holds no history itself (the spawned
  transactions keep their own category), so an orphaned *default* is harmless; wiring it into the
  guided category-deletion flow (`getCategoryUsage`, `reassignCategory`, `CategoryUsageDTO`)
  wasn't worth it.
- **Placed on `/budgets`** as a sibling block to Despesas Programadas — that page is already
  "Orçamentos e despesas programadas" and is where month planning lives. It is *not* inside the
  budget hierarchy/tree.
- Migration written and code shipped in the same pass; the migration itself must be applied by
  the user (`supabase db push`, or the SQL in `supabase/migrations/0038_recurring_incomes.sql`
  pasted into the SQL Editor) — an MCP `apply_migration` attempt was correctly blocked as an
  unapproved outward action.
- **Temporary bridge**: `getRecurringIncomes` swallows the "table not found" error (`42P01` /
  `PGRST205`, `isMissingTableError`) and returns `[]` so `/budgets` doesn't 500 in the window
  between shipping the code and running 0038. **Remove that guard once 0038 is applied** — it's
  a bridge, not a permanent tolerance.

---

# Documentation split (2026-08-31)

`AI_CONTEXT.md` and `ARCHITECTURE.md` had grown to ~89k tokens combined, auto-loaded every
session. The bulk was chronology — "decided X, corrected Y, revised Z" with full before/after
reasoning — valuable while a decision churns, dead weight once it stabilises. That narrative
was moved here; the loaded docs were rewritten to current-state rules plus the load-bearing
"why chose X over Y". No rule was dropped. If a loaded-doc section looks thin, its history is
in the matching section below.

---

# Accounts

- **`bank_accounts.initial_balance`** (migration `0005`) — the original schema only gave
  `CASH` an initial balance, so every new `BANK` account started at zero and needed an
  immediate `Ajustar Saldo` just to reflect reality. Now both `CASH` and `BANK` work the same:
  `balance = initial_balance + SUM(transactions affecting the account)`.
- **`closing_day`/`due_day` tightened 1-31 → 1-28** (decided 2026-08-09) — the same
  simplification real card issuers make, so a card closing on the 30th never has to
  special-case February. Enforced in `src/lib/validations/accounts.ts` + HTML `min`/`max`.
- **`credit_limit` required + `> 0`** — added optional in migration `0007`, made
  `NOT NULL CHECK (credit_limit > 0)` in migration `0008` (decided 2026-08-08, reversing the
  "optional" design). What stays soft-enforced is only the *purchase-exceeds-limit* warning,
  never the limit's presence.
- **Limit/overdraft editable anytime** (decided 2026-08-07) — banks routinely raise/cut these
  outside the user's control, so locking them to account-creation time drifts from reality
  immediately. Changing the limit never rewrites past purchases or warnings already shown.
- **"Editar Conta"/"Editar Cartão" dialog** — was `"Ajustar Limite"`/`"Ajustar Cartão"`,
  BANK/CREDIT_CARD only, limit + closing/due day only. 2026-08-07 it also took over
  closing/due-day editing for cards ("pode ser o mesmo menu... só mudar o label"). 2026-08-28
  it was renamed and extended to edit `name` + `institution_id` too, and shown for `CASH`
  as well (name-only) — closing the "no general account-level edit dialog" gap without a
  separate full-edit form. Internal file/component name `limit-adjust-dialog.tsx` /
  `LimitAdjustDialog` kept (display-only-rename precedent, same as Reservoir). `updateAccount`
  already accepted partial `name`/`institutionId`, so this was almost entirely UI.
- **`CREDIT_CARD` accounts show `totalCommitted / creditLimit` on the Accounts page**
  (decided 2026-08-08) — `AccountCard` used to show the meaningless `account.balance` for a
  card. Now it calls the same `getCardSummary` the Cards page uses so the two pages can't
  disagree.
- **Inconsistency warning icon** (2026-08-28) — a red icon-only `TriangleAlert` on
  `AccountCard` (`getInconsistency`, a pure figure comparison, not aggregation) for CASH
  negative / BANK past overdraft / card committed past `creditLimit`.
- **CASH accounts hide the institution selector** (2026-08-07) — cash in hand isn't tied to a
  bank; `institution_id` stays a valid nullable column at the schema level, the change is
  UI-only.

# Transactions

- **Default descriptions** for system-generated transactions that name an entity but have no
  free-text field (fixed 2026-08-07): `registerCardPayment` →
  `"Pagamento da fatura do cartão {nome}"`; `addReservoirTransaction`/`withdrawReservoir` →
  `"Movimentação da receita programada {nome}"`; `registerYield`/`reconcileAccountBalance` →
  `"Informar Rendimento — {conta}"`/`"Ajustar Saldo — {conta}"`; `payFixedExpense` →
  `"Pagamento — {nome}"`; `addDebtTransaction` → `"Movimentação da dívida {agent}"`.
  Previously several left `description` null or a generic string, showing blank/indistinct.
- **`CREDIT_CARD_PAYMENT` has one entry point** (Cards page "Pagar fatura") — the manual
  transaction form deliberately doesn't offer the type, so there's one path instead of two
  UIs doing the same thing slightly differently.

# Credit cards

- **Competence formula bug** (fixed 2026-08-23): `calculateInstallmentCompetences` only ever
  did step 1 (which billing cycle a purchase falls into — after `closing_day` rolls into the
  cycle closing the *following* month). Step 2 (which calendar month that cycle's invoice is
  actually due in) was missing. No-op when `due_day > closing_day` (the common case), wrong
  for e.g. closes-28th/due-10th: a purchase on Aug 23 belongs to the invoice due **Sep 10**,
  not Aug 10. Fixed by adding `dueMonthOffset = dueDay <= closingDay ? 1 : 0`. Only affects
  the *default suggested* competence on new/edited purchases — stored `card_installments.competence`
  is only regenerated on an actual edit, never recomputed live. A future session: any
  *unedited* purchase on a `due_day <= closing_day` card, created before this fix and never
  manually overridden, may still carry a stale one-month-early competence.
- **`PurchaseFormDialog` suggested today's month on open** (fixed 2026-08-26) —
  `suggestCompetence` only fired from the date/card `onChange` handlers; the field's initial
  value and post-create reset both hardcoded `monthKey(todayIso())`. Fixed by extracting
  `initialCompetenceMonth(purchaseDate, card)` and using it in all three places.
- **Two "how much used" figures split in meaning** (2026-08-07): `totalCommitted`
  (`getCardTotalCommitted`, every installment incl. future not-yet-due, minus payments) is
  the against-the-limit figure; `usedThroughCurrentMonth` (`getCardBalanceThroughMonth`,
  through today's real month) drives the "Pagar fatura" suggestion and stays anchored to
  today regardless of the page's month filter. `currentMonthInvoice` follows the `MonthNav`
  filter (previously it silently ignored the filter). The Cards "usado/total" line was
  switched from `usedThroughCurrentMonth` to `totalCommitted` in the same change.
- **Compras retroativas** (migration `0014`, 2026-08-10) — lets a user register a card
  purchase from before they started using the system with a prefix of installments already
  paid outside it. `card_purchases.paid_through_competence` → `card_installments.paid_before_system`
  (contiguous prefix). Originally the computed INCOME was a loose figure
  (`fetchRetroactiveIncomeEntries`) feeding only `getFinancialSummary`/`getMonthlyEvolution`,
  kept out of the category charts because it had no category to group under — so the income
  donut showed a smaller total than the monthly-evolution income bar with no visible reason.
  Fixed 2026-08-28 the same way `Estorno` was: migration `0030` adds the `is_system` INCOME
  category "Compras retroativas" (one row), `fetchPeriodEntries` emits those installments as
  INCOME entries tagged with it, `fetchRetroactiveIncomeEntries` removed. Filter-semantics
  change: the dashboard category filter now matches the system-category id, not the
  purchase's spending category.
- **`retroactiveIncomeShare`/`refundShare`/`adjustmentShare` → `*Amount`** (2026-08-28) —
  the badges showed a `%` of `periodTotal`; the user found "porcentagem é muito dificil de
  ler". Switched to raw R$ (`formatCurrency`), no calculation change, `periodTotal` dropped
  from `getFinancialSummary`. Then the Estorno and Compras-retroativas badges were removed
  from the UI entirely ("mais rastro contábil do que alerta") — only "Ajuste" stays, always
  `variant="warning"` (lost its `> 15%` threshold). `refundAmount`/`retroactiveIncomeAmount`
  stay in the DTO with no UI consumer.
- **Fatura pago/parcial** (2026-08-12) — `card_payments` has no competence column, so
  "how much of THIS month's invoice is paid" is derived (`currentMonthPaidAmount`,
  oldest-competence-first allocation — the same assumption `getCardBalanceThroughMonth`
  already made). Heuristic, not a real allocation: a payment meant to prepay a future month
  still shows as clearing the oldest first. `invoice-paid-badge.tsx` shared by `/cards` and
  `AccountCard`.
- **Open-invoice line** (2026-08-23) — both screens showed one invoice line tied to the
  viewed month, which conflates "the invoice being displayed" with "the invoice still open
  now" once `closing_day` has passed. `openInvoiceMonth`/`openInvoiceAmount` (anchored to
  today) render a second line only when it differs from the first.
- **Estorno credit made visible + auto-abate** (2026-08-28) — originally `card_refunds` was
  only seen by `getCardBalanceThroughMonth`/`getCardTotalCommitted`, so a 100%-refunded
  invoice still showed as debt in `currentMonthInvoice`/`InvoicePaidBadge`/"Despesas do
  mês", and a credit above the billed total was hidden by `Math.max(0, …)`. Now
  `currentMonthPaidAmount` includes refunds (excess cascades forward), `creditBalance`
  (>= 0) exposes the "saldo a favor". `getCardBalanceThroughMonth`/`getCardTotalCommitted`
  keep the `Math.max(0, …)` — the negative sign lives only in `creditBalance`.
- **`refundCardPurchase` advances not-yet-billed installments** (decided 2026-08-23 after
  the user reported a real Amazon-card refund: the 1st installment was already billed/paid
  and left alone, installments 2+ were all advanced by the issuer at once to the invoice
  open at refund time, along with the full credit). Multiple installments can end with the
  same `competence` — matches the real invoice; "N/total" numbering is cosmetically
  ambiguous but affects no total.
- **`advancePurchaseInstallments`** (2026-08-23) — first version treated "antecipar" as a
  payment; corrected the same day: it only remaps *when* installments bill (like
  `refundCardPurchase`), never creates a payment. To actually pay the now-current
  installments the user still uses "Pagar fatura".
- **`getDefaultCardsMonth`** (2026-08-28) — `/cards` used to always open on today's month.
  Now opens on *next* month when `getCardBalanceThroughMonth(card, todayMonth) === 0` for
  every card AND next month has installments. Deliberately based on
  `getCardBalanceThroughMonth` (nets out payments and refunds), not the
  `currentMonthInvoice`/`currentMonthPaidAmount` pair (which doesn't discount refunds).
- **Cards empty-state shortcut** (2026-08-24) — `/cards` with zero cards only showed static
  text pointing at Contas. The button now goes to `/accounts?newAccountType=CREDIT_CARD`,
  which `AccountsPage` reads into `AccountFormDialog`'s `initialOpen`/`initialType`.

# Categories

- **Re-import picker shows the FULL `is_default` catalog** (2026-08-08) — previously
  `getAvailableDefaultCategories` diffed against the user's own categories and hid
  already-imported ones, so there was no way to add a subcategory skipped under a category
  you already had. `getDefaultCategoryImportOptions` now returns everything with an
  `alreadyImported` flag; already-imported items render checked+disabled (browser omits
  disabled checkboxes from `FormData`, so the action still only gets new selections).
  `copyDefaultCategories` attaches a subcategory under an already-imported category to the
  existing copy (matched by `(type, name)`) instead of duplicating the category.
- **`DeleteCategoryDialog` reassign step** (fixed 2026-08-08) — it was silently dropping the
  "pick a target subcategory" half of the guided flow. This also surfaced a real bug in
  `reassignCategory`: reassigning away from a *subcategory* only updated `subcategory_id`,
  ignoring the target category the caller passed — it now writes both.
- **`createSubcategory` throws for an INCOME parent** (fixed 2026-08-23) — previously the
  "income category has no subcategory" rule relied only on Settings not rendering the
  create affordance. `validateCategoryTypeMatchesTransaction` (a separate, still-unused
  rule about a transaction's own type matching its category) remains dead code.
- **Onboarding conta padrão** (2026-08-23/24) — the audit found onboarding covered
  categories and budget but no account, so a new user could log nothing. `handle_new_user()`
  (migration `0025`) now also inserts a "Carteira" `CASH` account. Order was
  categories → account → budget, reordered 2026-08-24 to account → categories → budget
  ("Primeiro acesso... a tela inicial ser a conta inicial da carteira mesmo"). `/onboarding/account`
  only asks the wallet's real balance.
- **Quick-start whitelist** (2026-08-24) — first-time onboarding used to pre-check the entire
  `is_default` catalog. Now only 5 (`QUICK_START_CATEGORY_NAMES`: Alimentação, Compras,
  Moradia, Transporte, Salário). This list is onboarding-screen-only, unrelated to the
  `is_default` flag.
- **Per-screen help** (2026-08-24) — a `?` popover (`HelpButton`) on every main page, static
  2-3 sentence content. Deliberately not a spotlight tour ("tutorial tem que ser o básico
  de cada tela").

# Juros / Rendimentos / Ajuste

- **`Juros` became a dedicated action** (2026-08-28) — was hand-picked as a category on a
  normal 1x card purchase for the invoice's interest line. Since no `is_system` category is
  form-selectable anymore, `Juros` got the same treatment as `Rendimentos`/`Ajuste`:
  `accounts.service.ts#registerInterest({ accountId, amount, date? })`, explicit amount,
  branches on the account's DB-read type. UI: "Lançar Juros" in the account menu (BANK
  only) and the Cards page's new "Fatura ▾" dropdown.
- **`registerYield` is BANK-only** (2026-08-07) — physical cash doesn't yield.
  `reconcileAccountBalance` ("Ajustar Saldo") stays available for CASH+BANK.

# Estorno (migration `0019`, 2026-08-23)

The system audit flagged that there was no way to record a refund without either inflating
INCOME with an unrelated category or rewriting the original purchase and losing history. A
refund can happen months after the purchase, so the solution never "goes back in time" — it
always records the refund on the date it actually happened. Full refund only ("pra ser
reembolso creio que tenha que ser o total") — the amount is always the original total, never
client-supplied or editable, only the date is. Migration `0020` (`NOTIFY pgrst`) was needed
because `supabase db push` doesn't refresh PostgREST's schema cache the way the SQL Editor
does — it kept returning "Could not find the table 'public.card_refunds'".

# Debts

- **Settle-to-zero soft delete** (2026-08-07) — `addDebtTransaction` recomputes the real
  balance post-insert; `<= 0` deactivates the debt. Overpay is intentional (interest the
  creditor folded in), not an error. `DebtTransactionDialog` warns + requires a second
  "Confirmar quitação" click, but the actual decision is server-side from the real balance.
- **Default category** (migration `0015`, 2026-08-11) — `debts.default_category_id`, typed
  `EXPENSE` for PAYABLE / `INCOME` for RECEIVABLE (the direction a payment always produces).
  Prefilled only in `mode="payment"`, never `"increase"`. `RESTRICT` FK, special-cased in
  `countReferences`/`reassignCategory` (its column is `default_category_id`, no subcategory
  concept), surfaced as `CategoryUsageDTO.debtsCount`.
- **Debt + ledger entries editable/deletable** (migration `0016`, 2026-08-11) — `updateDebt`
  (agent/side/initial balance/default category); `DeleteDebtButton` (manual soft delete for a
  forgiven debt); `updateDebtTransaction`/`deleteDebtTransaction` propagate to the linked
  transaction, direction locked (`Math.sign` old vs new). This surfaced that `debt_transactions`
  had no `date` column at all — migration `0016` adds it (same gap `0011` fixed for
  `reservoir_transactions`).
- **Subtypes** (migration `0021`, 2026-08-23) — `debts.kind`
  (`PERSONAL`/`OVERDUE_BILL`/`INSTALLMENT_PLAN`, default `PERSONAL` preserves every existing
  debt). `INSTALLMENT_PLAN` label was "Parcelamento Combinado", renamed "Parcelamento
  Programado" 2026-08-25. `monthly_amount`/`due_day` validated in zod, not a DB CHECK.
  Migration `0022` = `NOTIFY pgrst`.
- **`INSTALLMENT_PLAN` start competence** (migration `0032`, 2026-08-29) — before this a plan
  only knew `monthly_amount`/`due_day`, so "ahead/behind" was impossible and "paid" was by
  calendar month (`paidThisMonth`). `start_competence` + automatic oldest-first payment
  allocation (`total paid ÷ monthlyAmount`, the card-invoice heuristic). "Se eu pago hoje
  uma fatura de setembro fica como pago em setembro." Backfill = `date_trunc('month',
  created_at)` (the kind was 6 days old). `paidThisMonth` stays in the DTO, no UI consumer.
  Migration `0033` = `NOTIFY pgrst`.
- **`OpenDebtsAlert` ("Dívidas em aberto") removed** (2026-08-28) — redundant with the new
  "Despesas de {mês}" card. Lost on purpose: the "total open balance of all non-PERSONAL
  debts, period-independent, visible even when the month is fully paid" lens. `MonthObligationsCard`
  follows the viewed month and only shows what's still unpaid *that month*.
- **Three separate screens** (2026-08-29) — the three `kind` values lived on one `/debts`
  screen with a "Tipo de dívida" selector. Split into `/debts` (PERSONAL, keeps side filter
  + 2 pies), `/overdue-bills`, `/installment-plans`. Presentation only — service, DTOs,
  validations, ledger pipeline, dashboard projection all unchanged. `DebtFormDialog` gained a
  `kind` prop and lost the selector (changing a debt's kind via UI is no longer possible).

# Budgets & Fixed Expenses

- **Budgets became month-scoped** (migration `0009`, 2026-08-08) — the biggest deviation
  from the original spec, which said "month is a query parameter, never a column". The old
  "standing target" let raising a budget (e.g. rent) silently overwrite history. Bundled:
  `getBudgetTree`/`getBudgetMonthWindow`/`cloneBudgetMonth` are new; `reconcileBudgetFloors`'s
  auto-raise-the-category behaviour became fixed-expense-only. Partial unique index
  `NULLS NOT DISTINCT (user_id, category_id, subcategory_id, month) WHERE active = true`.
- **Category ceilings never computed** (decided 2026-08-08, corrected mid-design after an
  initial draft tried the implicit "sum of subcategories" total). Rejected because a
  category's `actualAmount` already covers everything under it, tracked or not — an implicit
  sum would only reflect tracked subcategories, so an untracked expense would look like it
  blew a budget the user never set. Worked example: "Veículos" = R$1000, "Combustível" =
  R$800; an unbudgeted R$300 "Manutenção" pushes Veículos' actual to 1100 → Veículos flags
  EXCEEDED (soft signal) even though Combustível's 800 was never touched.
- **Subcategory-budget / subcategory-level fixed-expense saves never inflate the category**
  (fixed 2026-08-08, extended to fixed expenses 2026-08-10) — the original code reused the
  same auto-raise mechanism for both, so "Delivery: 400" under "Alimentação" with no
  category budget silently auto-created "Alimentação: 400". `deactivateCategoryBudgetIfOverCommitted`
  replaces raising with *erasing*: if the subcategory total reaches or exceeds the category's
  existing explicit row (exact fill counts, tightened 2026-08-10), that row is deactivated
  with a notice. A category with *direct* fixed expenses is never auto-deactivated (its
  floor can't be orphaned).
- **Tree editor doubles as bulk delete** (2026-08-08) — clearing a field that has a budget
  deactivates that row, same guards as the trash icon. "Instead of hunting down individual
  trash icons, blank out everything you want gone, save once."
- **A budget row that's a fixed-expense floor can't be deleted, only raised** (2026-08-08) —
  enforced in `deactivateBudget` server-side, plus the UI hides the trash icon.
- **Single unified `/budgets` page** (2026-08-08) — dropped the Orçamentos/Despesas Fixas
  tabs; the split made the hierarchy harder to see since a fixed expense already nests in its
  budget row. Bundled fixes: the tree's fixed-expense bar uses `actualAmount` not the
  `projectedAmount` placeholder; `/budgets` lists the month's transactions at the bottom via
  `TransactionExplorer`.
- **Payment icon always visible + "Cancelar pagamento"** (2026-08-10, after a test payment
  left real data stuck "paid"). `PayFixedExpenseDialog` branches on `isPaidThisMonth`: paid
  shows a summary + rollback via `cancelFixedExpensePayment(fixedExpenseId, month)`, scoped
  strictly to the viewed month.
- **Fixed expense payments support CREDIT_CARD** (migration `0012`, 2026-08-10) — `/budgets`
  used to filter the account pickers to non-CREDIT_CARD, so a card-billed subscription had
  no valid way to be registered. `payFixedExpense` branches on the server-read account type:
  CREDIT_CARD → 1x `card_purchases` linked via `card_purchases.fixed_expense_id`. Both
  pickers now use the shared `AccountSelect`.
- **Amount history** (migration `0023`, 2026-08-23) — `fixed_expenses.amount` was one value
  for the expense's whole life, so editing rent R$1500 → R$2000 rewrote every past month
  (the same bug `0009` fixed for `budgets`). `fixed_expense_amount_history`
  (`{fixed_expense_id, amount, effective_from}`); `updateFixedExpense` writes a new row at
  `effective_from = current month` (never retroactive, never asked). `fixed_expenses.amount`
  stays as a cache of the latest value. Migration `0024` = `NOTIFY pgrst`.
- **Link-existing-payment mode** (2026-08-23) — after the user deleted the "Claude" fixed
  expense by mistake (it had an August payment) and recreating it lost the trace.
  `PayFixedExpenseDialog` gained a "Já lancei isso manualmente" mode listing EXPENSE rows
  with `fixed_expense_id IS NULL`, filtered by the fixed expense's category.
  `getUnlinkedExpenseCandidates`/`linkExistingTransaction`.
- **Competence window** (migration `0026`, 2026-08-25) — a fixed expense was perpetual by
  construction, so a canceled or not-yet-started subscription still imposed its floor on
  every month. `start_competence` (required) / `end_competence` (optional). "Fim" is a
  direct month picker, never auto-computed from a cancellation date (explicit user choice).
  `getSubcategoryBudgetFloor` gained a `month` parameter it didn't have before. Migration
  `0027` = `NOTIFY pgrst`.
- **`fixed_expense_amount_history` vs the competence window** (clarified 2026-08-25) — the
  user asked whether the history table became redundant. It didn't: the window answers "does
  the expense exist this month?" (existence boolean); the history answers "how much did it
  cost this month, given it existed?" (`getFixedExpenses(month)` runs for any past month so
  the user can compare planned-vs-actual of that month, which is only correct with the value
  that applied *then*).
- **Hard delete, no `active`** (migration `0028`, 2026-08-25, real production bug) —
  `deactivateFixedExpense` only ran `active = false`, leaving `fixed_expense_id` on whatever
  row it had paid pointing at a still-existing "deleted" row, so `getUnlinkedExpenseCandidates`
  (which needs `fixed_expense_id IS NULL`) could never offer it for re-link. Dropped the
  column, `deleteFixedExpense` runs a real `DELETE` (`ON DELETE SET NULL` clears the link).
  Every already-soft-deleted row was hard-deleted as part of the migration — including a real
  "Claude" expense whose linked `card_purchases` became available to re-link. Migration
  `0029` = `NOTIFY pgrst`.

# Reservoir (Receita Programada)

- **Display-only rename** (2026-08-07) — "Reservatórios"/`Droplets` → "Receita
  Programada"/`Vault`. Route (`/reservoirs`), tables, service, DTOs unchanged by design.
  Search the codebase for `reservoir`, not "receita programada".
- **Hard delete, not `active`** (2026-08-10) — `deactivateReservoir` was defined but never
  wired to any button; there was no way to delete a single ledger entry. Both now use a real
  `DELETE`. `deleteReservoirTransaction`: if it's a withdrawal, the linked
  `transactions`/`card_purchases` row is deleted too (a ledger entry's only reason to exist
  is that specific withdrawal). `deleteReservoir`: `reservoir_transactions` cascade away, but
  a withdrawal's linked row is untouched (the FK points the other way) — real money history
  always survives. `deactivateReservoir` removed as dead code. The `active` column itself is
  still in the schema and `getReservoirs()` still filters `.eq("active", true)` — vestigial,
  permanently `true`, a future cleanup migration could drop it.
- **Reservoir-level defaults** (migration `0010`, 2026-08-09) — `default_percentage`,
  `default_destination_account_id`.
- **`reservoir_transactions.date`** (migration `0011`) — added, backfilled from `created_at`;
  the AccrualDialog's date picker was silently discarded before (the column didn't exist).

# Dashboard

- **Period presets removed** (2026-08-28) — "Retire o filtro de periodo desta tela... vai
  pesar muito a tela... pretendo refaze-lo talvez em alguma aba de relatorios no futuro". The
  presets (Mês / 3 / 6 / 12 meses / Ano / Personalizado) and custom range are gone;
  `parseDashboardFilters` always resolves to a single month. `resolvePeriodPreset`/
  `DashboardPeriodPreset` in `date.ts` are left unused for a future reports tab. The Monthly
  Evolution 15-month window is independent and unchanged.
- **"Tipo" dropdown folded into the category filter** (2026-08-28) — checking a whole
  "Receitas"/"Despesas" group (via `onToggleGroup` → `useCategoryFilter().setGroup`) is the
  new "só receitas"/"só despesas". Tri-state group checkbox. Not a perfect equivalent
  (selecting all categories of a type excludes *uncategorized* rows of that type) — accepted.
- **"Comparativo" horizontal-bar charts removed** (2026-08-28) — `CategoryBars` duplicated
  the donut's data once both expense+income pairs existed. Deleted with `getCategoryComparison`
  and `CategoryComparisonDTO`. Same as `income-expense-chart.tsx` was on 2026-08-14.
- **Monthly Evolution window** — was inheriting the page's period preset (so the default
  "Mês" preset rendered it as a single bar). Fixed to always 12 months back + 3 forward from
  the viewed month (`monthlyEvolutionFilters` built separately in `dashboard/page.tsx`). The
  3 future months exist so already-scheduled card installments show.
- **`getCurrentMonthObligations` / "Despesas de {mês}" card** (2026-08-28) — replaced the
  "Vence essa semana" alert (`upcoming-due-alert.tsx`, removed): whole month not ≤7 days,
  three sources not just fixed expenses, a pay button per row. Also absorbed `OpenDebtsAlert`.
  First version counted card by `getCardBalanceThroughMonth` and undercounted (showed 4.803
  when DESPESAS was 6.306); fixed the same day to count card by competence
  (`currentMonthInvoice`/`currentMonthPaidAmount`). Follows the viewed month
  (`getCurrentMonthObligations(month)`), was today-anchored initially.
- **Unpaid-obligations projection spread to the whole dashboard expense side** (2026-08-28) —
  "Dashboard Graficos de Despesas por categoria e Card de Despesas devem seguir a mesma
  regra". `fetchUnpaidObligationEntries` returns the viewed month's unpaid fixed expenses +
  `PAYABLE` `OVERDUE_BILL`/`INSTALLMENT_PLAN` as synthetic EXPENSE entries;
  `fetchPeriodEntries`/`getFinancialSummary`/`getCategoryDistribution`/`getMonthlyEvolution`
  gained an `obligationsMonth?` param. DESPESAS/Balanço/expense donut/viewed-month evolution
  bar all now project. A deliberate documented break from "Money Reality Rules" — dashboard
  presentation only.
- **`getDefaultDashboardMonth`** (2026-08-28) — mirrors `getDefaultCardsMonth`: without
  `?month=`, opens on next month if today's obligations are all paid and next month has
  something to show.
- **Evolução mensal projects every bar, not just the viewed month** (2026-09-06) — "Grafico de
  evolucao mensal no dashboard so conta despesas fixas no mes corrente... tem q sempre ter o
  mesmo calculo, ou seja ser sempre completo". Before, `getMonthlyEvolution` passed a single
  `obligationsMonth` to `fetchPeriodEntries`, so only the viewed-month bar folded in unpaid
  fixed expenses / `INSTALLMENT_PLAN` — every other bar (incl. the 3 future months, which only
  had scheduled card installments) looked artificially short. Now the param is
  `obligationsMonths?: string[]`; `getMonthlyEvolution` passes its whole 15-month window and
  `fetchUnpaidObligationEntries` loops per month (`getFixedExpenses` per month in parallel,
  `getDebts()` once). `OVERDUE_BILL` is a one-off lump with no competence, so it's projected
  only into the current real month — repeating it across 15 bars would just add the same figure
  everywhere. Still a dashboard-presentation-only break from "Money Reality Rules"; the DESPESAS
  card / Balanço / expense donut still project the single viewed month via `[viewedMonth]`.
- **Evolução mensal — janela 15→6, valores no gráfico, cor da barra de Metas** (2026-09-07) —
  "exibir menos meses... 3 meses no passado o mes corrente e 3 no futuro" e depois "tire mais
  um mes do passado assim exibimos apenas 6 meses". `monthlyEvolutionFilters` em
  `dashboard/page.tsx` passou de `-11 / +3` para `-2 / +3` (6 barras). O serviço
  `getMonthlyEvolution` nunca teve tamanho de janela fixo — só itera `periodStart→periodEnd` —
  então a mudança foi só na página. Pedido paralelo: "ver os valores todos... no celular pra ver
  isso é mais difícil". Testadas 3 alternativas (tabela sempre visível / rótulo por barra —
  encavalava / barras horizontais — descartada). Ficou: **um bloco de 3 valores por mês
  desenhado acima das barras** (`MonthValueLabels`, via `useXAxisScale`/`usePlotArea` do
  recharts 3.x — `Customized` não injeta mais `xAxisMap`), **fonte responsiva** derivada da
  largura de cada banda por um `ResizeObserver` no container (piso 7,5px, teto 13px), e um botão
  **"Exibir lista"/"Ocultar lista"** que revela a tabela de valores exatos (era "Ver valores
  exatos", trocado porque os valores já são exatos no gráfico). Valores no bloco vão sem o
  prefixo `R$` (não cabe com ele em 6 meses no celular); a tabela mantém o `R$` completo. A
  barra de Metas e seu rótulo passaram de `--color-accent` para `--color-accent-500` e o texto
  de ajuda de "barra roxa" para "barra azul" (o usuário lia a cor anterior como roxa).
- **Cor de Metas padronizada em azul** (2026-09-07, mesmo turno) — "podemos padronizar para
  sempre este mesmo azul". Os donuts de meta (`goal-card.tsx`, `goals-overview.tsx`) e a barra
  do "Acumulado guardado" (`goal-accumulation-chart.tsx`) usavam `--color-success-500` (verde),
  o que o usuário mesmo notou depois: verde é a cor de receita e não batia com a barra de Metas
  da Evolução mensal. Todos passaram a `--color-accent-500`. A `ReferenceLine` "Alvo total" do
  "Acumulado guardado", que era `--color-accent`, virou `--color-warning-500` (âmbar) pra não
  encostar na cor da barra. Sem token semântico novo (`--color-goal` etc.) — o projeto usa os
  tokens de escala direto no código, então ficou `--color-accent-500` literal nos 4 pontos.

# Performance pass (2026-08-10, migration `0013`)

Dashboard/filter/tab switches felt sluggish even with little data. Root causes, none of them
data volume: (1) `getOptionalUser()` calls `supabase.auth.getUser()` which always revalidates
against the Auth server (by design — never trust a local JWT server-side), and every service
function called it independently → 8-10 redundant round-trips per dashboard load. Now wrapped
in React's `cache()`. (2) `getDebts`/`getReservoirs`/`getFixedExpenses`/`getBudgets`/
`getBudgetTree` used sequential `for...await` loops for per-row aggregates → one round-trip
per row. All parallelized with `Promise.all`. (3) Schema had exactly one explicit index;
migration `0013` added indexes on every FK/filter column (Postgres never auto-indexes FKs) —
real but secondary at current row counts. Alongside: every `(app)` route got a `loading.tsx`
(`loading-overlay.tsx`), and `NavigationProgressProvider` wraps `router.push` in
`useTransition` to show the same overlay on searchParams-only changes (which don't trigger
Next's `loading.tsx`).

# Resolved bugs (kept for the record)

- **`is_system` categories were budget-plannable in the tree editor** (fixed 2026-08-31) —
  `BudgetTreeFields` (shared by "Planejar orçamentos" and the onboarding budget step) filtered
  `c.type === "EXPENSE"` but not `!c.isSystem`, so `Ajuste` / `Juros` / `Estorno` / `Pagamento
  de Cartão` showed up as rows you could set a budget on — contradicting the documented rule
  (`is_system` is never form-selectable) and the single-row `BudgetFormDialog`, which uses
  `CategorySelect` (already filtered). Added `&& !c.isSystem` in `budget-tree-fields.tsx`,
  `budget-tree-editor.tsx`, and `onboarding-budget-form.tsx`.
- **`src/types/database.ts` had drifted from `schema.sql`** (fixed 2026-08-31) — during a full
  code/doc reconciliation pass: `BudgetRow` was missing `month` (NOT NULL since migration
  0009), `TransactionRow` was missing `refund_of_transaction_id` (0019); `card_refunds` (0019)
  and `fixed_expense_amount_history` (0023) had no row interface at all. All added. Also
  corrected `ARCHITECTURE.md`'s `getAccountBalance` CREDIT_CARD contract line (it claimed
  "totalCommitted − totalPayments, floored at 0"; the code returns a negative raw-sum figure
  with no consumer) and `AI_CONTEXT.md`'s reservoir-withdrawal note (the "(or `card_purchases`)"
  path is documented but not implemented).
- **Edit paths skipped validation** (fixed 2026-08-23) — `updateAccountAction`/
  `updateCardPurchaseAction` called their services directly, bypassing
  `updateAccountSchema`/`updateCardPurchaseSchema` (dead code at the time). Both now
  `.parse()` the merged `{ id, ...input }` first.
- **`updateCardPurchase` `??` vs `!== undefined`** (fixed 2026-08-08) — merged
  `categoryId` with `input.categoryId ?? current.category_id`, so clearing a purchase's
  category to "Sem categoria" via inline edit never persisted (`??` treats explicit `null`
  like `undefined`). Switched to `input.categoryId !== undefined ? … : …`. Also added the
  missing `revalidatePath("/budgets")` to `inlineEditTransaction`.
- **`TransactionViewDTO` installment rows passed the installment id to `updateCardPurchase`**
  (fixed 2026-08-08) — a `card_purchases` update keyed on an installment id matched zero rows
  and threw. Fixed by adding `TransactionViewDTO.purchaseId` (set only for
  `source: "installment"`).
- **Phantom scrollbars on every dialog** (fixed 2026-08-23) — `DialogContent` had
  `overflow-y-auto` on the element rendering `<CornerMarks />`, whose `-6px` negative offsets
  bleed past the box edge and count as overflow. Fixed by moving the scroll to an inner
  `<div className="overflow-y-auto p-4">` around `{children}` only.
- **Month-label click did nothing** (fixed 2026-08-07) — the month navigator overlaid an
  invisible `<input type="month">`; browsers only react to a click on their own
  calendar-icon hit-area. Fixed by a shared `month-picker.tsx` calling `showPicker()` from
  the wrapping label's `onClick`.
- **`/accounts` "Total em contas" donut dropped negative-balance accounts** (fixed
  2026-08-26) — it summed from the array already filtered to `balance > 0`. Now the center
  label uses the true `netTotal` from every account; the pie keeps the positive-only slices.
- **Standalone "Reclassificar em lote" button removed** (2026-08-07) — bulk reassignment now
  only exists inside `DeleteCategoryDialog`'s guided-deletion step.
  `bulkReassignTransactions`/`batch-reassign-dialog.tsx` deleted.
- **`0002_seed.sql` hand-edited after being applied** — its current content already omits the
  "Pagamento de Cartão" subcategory `INSERT` that migration `0006` was written to delete, so
  `0006`'s `DELETE` is a no-op against a fresh database. The migration history as it reads
  no longer matches what the file sequence implies. No fix — rewriting `0002` again would
  repeat the mistake. This note exists so a future session doesn't try to reconcile it.

# Found, not fixed — needs a product decision

Paying a "Despesa Programada" via a credit card whose invoice already closed for the current
cycle can leave that expense permanently showing as unpaid/overdue for the month it was due.
Reproduced: "Streaming X" (`dueDay=10`, card closes the 5th) paid on the 26th → the
`card_purchases` installment correctly bills to *next* month's invoice, but
`getFixedExpenses(month)` computes `isPaidThisMonth` by matching a linked installment's
competence to the viewed month, so the payment only ever satisfies next month. The "Despesas
de {mês}" card keeps showing it "Atrasada" with no way for that specific month to be marked
paid. May be intentional (the competence shift for the charge is already accepted) but the
user-facing consequence — an alert that can't be silenced by the action it demands — needs a
decision, not a unilateral fix.

# Known layer disagreements (low priority)

- **`reservoirs.active`** — vestigial, see "Reservoir" above.
- **`percentage` range** — `src/lib/validations/reservoirs.ts` allows `0`
  (`z.number().min(0).max(100)`), the DB `CHECK` on `reservoirs.default_percentage` /
  `reservoir_transactions.percentage` requires `> 0`. Submitting exactly `0` passes zod and
  fails at the DB with a raw Postgres error. Probably align zod to `> 0`.

# Mobile usability pass (2026-08-26)

Applied every fix from a 375×812 audit, presentation-layer only: empty chart cards stopped
reserving a fixed 320px; the dashboard period-preset row became horizontally scrollable
(`w-0 min-w-0 flex-1 overflow-x-auto`); `SelectTrigger` truncates instead of wrapping;
"Vence essa semana" got an inline "Pagar" per row; the Transaction Explorer got a stacked
card layout below `sm:`; the three row-action icon buttons grew to ~34×34px (real padding,
not the negative-margin trick, so adjacent hit boxes can't overlap); `/budgets`'s three top
actions got a hierarchy ("Planejar orçamentos" primary, the rest secondary); `/reservoirs`'
header got `flex-wrap`. (Some of these — the period-preset row, the "Vence essa semana"
alert — were later removed for unrelated reasons.)

**2026-10-04 — Cards "Evolução mensal do cartão" window 13 → 6 months.** The chart showed ±6
months around the viewed month (13 bars), too dense to read, especially on mobile. Shrunk to
2 months back + viewed month + 3 forward (6 bars), the same window the dashboard's monthly
chart adopted on 2026-09-07. Change lives in `cards.service.ts#getCardMonthlyEvolution`.

# Crédito avulso no cartão + "Nova movimentação" com seletor (2026-11-22, migration `0040`)

Caso real que motivou: o usuário assinava Amazon Prime anual em 12x de 13,90 no cartão; ao
assinar PicPay Plus (que inclui o Prime por 11,99/mês em outro cartão), a Amazon creditou R$
133,44 proporcionais na fatura corrente **mas manteve as parcelas de 13,90 programadas**. O
estorno existente (`refundCardPurchase`) não servia: só aceita estorno integral de uma compra,
reclassifica a compra pra "Estorno" e antecipa as parcelas.

Decisões:
- **Reaproveitar `card_refunds`** (`card_purchase_id` passa a ser nullable + `description`) em
  vez de tabela nova — ela já se comportava como crédito em toda a pipeline (pool oldest-first,
  limite, `creditBalance`, RECEITA no dashboard pela própria `category_id`).
- **Categoria**: o usuário ficou em dúvida entre "Estorno" e uma genérica. Escolhida a nova
  is_system INCOME **"Crédito no Cartão"**, com o motivo na descrição — "Estorno" ficou com o
  significado de estorno integral (com reclassificação), e um crédito avulso pode ser reembolso
  do banco, cashback etc. Sem seletor de categoria (o usuário preferia não ter que escolher).
- Créditos aparecem **na lista da fatura, em verde** ("tudo que é positivo"), na fatura da
  competência aberta na data do crédito. Isso vale também pros estornos integrais.
- Pedido do usuário no mesmo turno: os botões "Nova compra" (/cards) e "Nova movimentação"
  (/transactions) viraram "Nova movimentação" com um dropdown de tipo como 1º campo, reusando os
  formulários dos menus ("Fatura ▾" e o menu da conta). É o começo de uma ideia maior de atalhos
  — um menu flutuante configurável pelo usuário está planejado pra depois (os relatórios vêm
  antes).

**Mesmo dia — fatura do crédito editável (migration `0041`).** O usuário pediu que a fatura do
crédito (antes só um rótulo "Aparece na fatura de X", derivado da data) fosse editável como o "Mês
da 1ª parcela" de uma compra: cartões cujo fechamento escorrega por cair em fim de semana jogam o
crédito em outra fatura. Virou a coluna `card_refunds.competence` (backfill = fatura aberta em
`refund_date`). Pra a lista da fatura, o pool de pagamento e o dashboard não discordarem, a
competência passou a substituir `refund_date` em todos eles — inclusive o mês da RECEITA no
dashboard, que antes era o mês de `refund_date` (agora segue a regra de competência do cartão).

---

# Relatórios salvos (2026-11-22, migration `0042`)

User request: "relatórios gráficos… semelhante à dashboard porém com filtros salvos e mais um
filtro de período" — e.g. a "Poker" report (his poker income/expense categories) or a trip. The
removed dashboard period presets (2026-08-28) were always meant to land here.

Decisions asked up front and answered by the user:
- **Card purchases**: "se quero ver o impacto mês a mês seria as parcelas, se quero saber o quanto
  estou gastando em si seria o valor cheio" → a per-report `card_basis` toggle, default competence.
- **Trips**: categories alone don't capture a trip; tags were offered but the user asked for "todo
  filtro que pudermos ter" — description search + period + categories + accounts + card basis.
  Tags stay a possible later addition.
- **Projections**: "igual ao dashboard". Narrowed while building to *current month onward* — a
  "todo o período" report would otherwise get a fixed-expense placeholder for every past month
  since `start_competence` (backfilled to 1970) — and made a per-report switch.
- **Periods**: mês atual, mês passado, últimos 3/6/12, este ano (Jan–Dec even mid-year, for future
  installments), ano passado, todo o período, personalizado (two dates).

Editing is a dialog ("Editar filtros") rather than live URL-driven filters with a save button —
simpler, and the saved definition is always what the page shows (donut clicks are the only
unsaved, temporary narrowing).

Follow-up (2026-11-25): a fourth summary box, "Ainda a realizar". User: on "todo o período" the
accumulated result should stay the whole thing, but a separate box should show what's still
future (e.g. a poker debt with R$ 1.000 left to pay) — "na maioria das vezes negativo". Defined as
entries dated after today + every projected unpaid obligation (an obligation of the current month
is still "to pay" even though its projection is dated the 1st). Shown only when non-empty.

Follow-up (2026-11-25): report charts showed long runs of empty months (a "Poker" report over
"Todo o período" drew Jan/25–Jul/27 with data in only 4 months). User asked for "uma inteligência
melhor", scroll and zoom when there's a lot of data. Done as: trim leading/trailing empty months,
Mês/Trimestre/Ano grouping (auto default by span), and horizontal scroll with a minimum bar width.
While testing, found "Todo o período" ended at the last real row — cutting off the current month's
projections and an open installment plan's remaining months, which emptied "Ainda a realizar";
the end is now extended to today's month and every open INSTALLMENT_PLAN's last competence.

### 2026-11-25 — Relatórios: data da parcela no Explorer
No relatório (vários meses), as parcelas de uma compra apareciam todas com a data da compra —
parecia lançamento duplicado (ex.: 8 linhas "Bruna 12/08/2026 -R$ 1.250"). Agora o relatório usa
a data de vencimento da fatura de cada parcela (`getTransactionsFiltered(…, { installmentDate: "due" })`)
e toda linha parcelada ganha o selo "parcela N/total" (dashboard também). O dashboard continua com a
data da compra: é um mês só, não repete.
Mesmo dia: a lista de lançamentos por caixa em `/budgets` (e o Explorer) passou a mostrar a
subcategoria (senão a categoria) quando o lançamento não tem descrição, em vez de "Sem
descrição", e o selo "parcela N/total" igual ao relatório. Helpers compartilhados em
`src/lib/utils/transaction-labels.ts`.

## 2026-12-09 — "Isento este mês" em Despesas Programadas (migration 0043)

Pedido do usuário: marcar um mês de uma mensalidade programada como isento, com motivo opcional,
porque as isenções reais não viram regra (Unimed isenta uma fatura a cada X meses pagando em dia;
anuidade do cartão isenta acima de um gasto X). Ele pediu explicitamente que a isenção seja uma
movimentação vinculada de valor zerado (o sistema barrava zero), mantendo zero/negativo barrado em
qualquer outro caso. Até então a trava de valor > 0 existia só no zod/UI; com a isenção ela foi
para o banco (`CHECK (amount > 0 OR (is_exempt AND amount = 0))`) — nenhuma linha existente tinha
amount <= 0. A transação isenta não tem conta (nenhum dinheiro saiu). Primeira versão do CHECK
exigia `fixed_expense_id IS NOT NULL`, removido antes de aplicar porque o FK é `ON DELETE SET NULL`
e travaria a exclusão da despesa programada.


## 2026-12-13 — "Vigência das parcelas" (sem migration)

Pedido do usuário: uma compra de teste 18x R$ 5,55 caiu no dia de fechamento; aquele banco não
cobrou a parcela no mês (não aceita duas parcelas da mesma compra na mesma fatura) e empurrou o
parcelamento inteiro um mês. Outro cartão poderia aceitar. Como a regra varia por emissor, em vez
de modelar "política do cartão" foi feito um editor manual por parcela
(`updatePurchaseInstallmentCompetences`), com "mover as seguintes junto" ligado por padrão.

Achado no caminho: `updateCardPurchase` regenerava todas as parcelas a cada edição, porque o
formulário completo sempre envia valor/data/parcelas/mês — então editar só a descrição de uma
compra antecipada ou **estornada** desfazia a antecipação/o adiantamento do estorno. Corrigido:
agora compara com o que está gravado e só regenera se algo que molda o cronograma mudou.

Testado no browser (conta de teste): ajuste da parcela 2 com cascata; edição só de descrição
preservando o ajuste; "Antecipar parcelas" sobre o cronograma ajustado (contíguo, correto);
validação de ordem; estorno (todas pra fatura aberta, botão de vigência some).


## 2026-12-13 — Marcadores na "Vigência das parcelas" (sem migration)

Pedido do usuário: além de "paga antes do sistema", a tela deve mostrar o "Paga" verde que já
existe para fatura paga, e travar essas parcelas ("fatura já paga não deveria ser alterada"), e um
marcador parecido para a parcela da fatura atual. A conta de fatura paga, que vivia inline em
`getCardSummary`, foi extraída para `src/lib/utils/invoice.ts` e passou a ser avaliada por mês
(`getCardPaidInvoiceMonths`), para a tela e o badge nunca divergirem. Decisões: a parcela da fatura
atual (fatura aberta, a mesma do "Antecipar") fica editável, porque é justamente a que o banco
costuma empurrar; e, coerente com "fatura paga não muda", também não se pode mover parcela PARA
dentro de uma fatura paga.


## 2026-12-13 — "Evolução mensal do cartão": verde só com crédito até aquele mês

Achado testando a vigência: o split pago/falta pagar do gráfico somava **todos** os estornos/créditos
até o fim da janela de 6 meses, enquanto `getCardSummary` (selo "Paga" / "Em atraso") só conta os
com `competence` até o mês da fatura. Resultado: um "Lançar crédito" na fatura de março pintava de
verde novembro–fevereiro, que o resumo mostrava em atraso — e a cor de um mês mudava conforme o mês
navegado (a janela incluía ou não o crédito). Corrigido usando `computeInvoicePaidAmount` com o
pool por mês. Estorno integral continua verde (o crédito cai na fatura aberta, a mesma para onde
as parcelas vão); "Antecipar" continua só aumentando o vermelho. Junto: a lista da fatura em
`/cards` desempata compras do mesmo dia por descrição e número da parcela (6/8, 7/8, 8/8).

## 2026-12-17 — "Sempre hoje" no período personalizado dos relatórios (migration 0044)

Pedido do usuário: poder usar a data de hoje no início e/ou no fim do período personalizado, pra o
relatório ficar dinâmico. Gravado como flag por ponta (não como a data do dia em que salvou, que
congelaria o período) e resolvido a cada abertura em `resolveReportPeriod`.

## 2026-12-20 — Apagar/editar pagamento de fatura e confirmação de saldo negativo (sem migration)

Bug: em 18/12 o usuário tentou apagar 3 vezes um "Pagamento de Cartão" em Lançamentos e deu
erro `violates foreign key constraint "card_payments_transaction_id_fkey"` — `deleteTransaction`
apagava só a linha de `transactions`, e `card_payments.transaction_id` não tem ON DELETE. O
motivo de apagar: na correria ele escolheu a conta pagadora errada e acabou contornando com uma
transferência entre contas. Pedido: poder apagar E editar o pagamento. Resolvido em código, sem
migration: o delete apaga `card_payments` antes (e recoloca se o delete da transação falhar);
a edição reaproveita o `PaymentForm` (`updateCardPayment`, conta/valor/data nas duas linhas).

No mesmo pedido: ele mesmo tinha liberado contas ficarem negativas, mas o caso mostrou que um
saldo negativo costuma ser erro de input — então negativo continua permitido, só que sempre com
confirmação, e a pedido dele numa varredura do sistema todo (todas as operações que tiram
dinheiro de uma conta). Escolhido um guard único no servidor (`balance-guard.ts`), chamado antes
da primeira escrita de cada operação, para que a recusa não deixe nada pela metade e o reenvio
confirmado refaça a operação inteira (ex.: `createGoal`/`createDebt` checam antes de criar a
meta/dívida). Ficaram de fora: criar conta com saldo inicial negativo e o onboarding (o usuário
digita o próprio saldo de partida ali).

## 2026-12-20 — Correções da auditoria mobile: B1–B5, B7–B12 (sem migration)

Pedido do usuário depois de ler a auditoria (`DOC/AUDITORIA_MOBILE_2026-12.md`): corrigir B1–B5 e
B7–B12 e subir. Pontos que não saem do código:

- **B9 do jeito do usuário**: além de tirar as categorias zeradas, ele pediu mais fatias (antes a
  legenda cortava em 8) e "o resto junto" pra legenda sempre somar 100%. Ficou top 10 + uma fatia
  "Outras N categorias" — não "Outros", porque o pacote inicial tem uma categoria real "📦 Outros"
  e as duas ficariam iguais na legenda. "Sem categoria" nunca entra no grupo (o filtro não combina
  `uncategorizedOnly` com ids de categoria).
- **B6 ficou de fora por decisão dele**: em vez de remendar a árvore, os orçamentos vão virar
  perpétuos, com início e fim de competência como as despesas programadas. Editar um orçamento em
  dezembro fecha a linha antiga em novembro e abre uma nova de dezembro em diante, "isto é
  importante pois n pode editar o passado". Ainda não implementado (ver "Open issues" no
  ARCHITECTURE.md).
- **B3**: o reset usa o fluxo PKCE padrão do Supabase, então o link só funciona no mesmo navegador
  que pediu. No iPhone com o app instalado, o link do e-mail abre no Safari, que não divide cookies
  com o app — por isso o callback também aceita `token_hash` (funciona em qualquer navegador, se o
  template de e-mail do Supabase for trocado pra ele) e a tela de login explica o link inválido.
  "Trocar senha" em Configurações reaproveita `/reset-password` (parte do F13).
- **B7**: em vez de passar o rótulo à mão em cada `<SelectValue>` (dezenas de lugares), o `Select`
  compartilhado acha o rótulo do item escolhido nos próprios filhos.
- **Bug achado nos testes, anterior a estas mudanças**: `/reservoirs` caía em erro ("Primitive.button
  failed to slot onto its children") — reproduzido com as mudanças guardadas no stash. A página
  (Server Component) passa `trigger={<button>…</button>}` pro diálogo (client); o React manda esse
  elemento como referência lazy, e o `Slot` do Radix só desembrulha um nível. Corrigido nos
  wrappers compartilhados `DialogTrigger`/`PopoverTrigger`/`DropdownMenuTrigger`
  (`useResolvedChild`, desembrulha todos os níveis antes), o que cobre qualquer tela que passe
  `trigger` de um Server Component.

## 2026-12-20 — Orçamentos perpétuos (auditoria B6, migrations 0045/0046)

- **Antes**: uma linha de `budgets` por mês (`0009`). Mês novo começava vazio até o usuário clicar
  em "Clonar de {mês}", e nesses meses as despesas programadas da categoria sumiam de `/budgets`
  (auditoria B6) — ainda que o Dashboard as listasse como atrasadas.
- **Decisão do usuário**: o orçamento fica "infinito", como as despesas programadas, com início e
  fim. Editar em dezembro deixa a linha antiga até novembro e cria outra de dezembro em diante —
  "isto é importante pois não pode editar o passado". Excluir num mês encerra no mês anterior.
- **Conversão dos dados (0045)**: por linha (usuário, categoria, subcategoria), meses seguidos com
  o mesmo valor viraram um período só; o período que terminava no último mês planejado do usuário
  ficou em aberto. Um período que acabava antes (o usuário parou de planejar aquela linha) ficou
  fechado — ex.: um orçamento só de agosto continua só em agosto.
- **Expand/contract**: `0045` deixou `month` nulo com um trigger-ponte (código antigo em produção
  ainda inseria por mês); `0046` remove a coluna depois do deploy.
- **Mudou junto**: o botão "Clonar" sumiu; qualquer mês do atual em diante pode ser planejado (antes
  só o atual e o próximo); o piso das despesas programadas passou a valer na janela inteira da
  linha (máximo entre os meses); a árvore mostra despesas programadas sem orçamento ("sem
  orçamento") em vez de escondê-las; cada orçamento mostra "desde {mês}".

## 2026-12-21 — "Planejar orçamentos" e usabilidade da auditoria mobile (sem migration)

- **"Planejar orçamentos"** tinha dois problemas achados pelo dono: rolagem dupla (o
  `DialogContent` recebia `overflow-y-auto` por cima da rolagem interna do próprio diálogo) e
  valores velhos — o estado dos campos vinha de um `useState` inicializado uma vez só, então depois
  de editar um orçamento por outro caminho o editor seguia mostrando o valor antigo até recarregar
  a página pelo menu. Agora os valores são remontados a partir dos orçamentos atuais a cada
  abertura.
- **Itens de usabilidade liberados pelo dono** (U1, U3, U5, U6, U9, U10, U11, U13, U15, U17, U19,
  U21, U22 de `AUDITORIA_MOBILE_2026-12.md`):
  - U1: área de toque mínima de 44×44 por CSS (`@layer base`, só em tela de toque) em vez de
    aumentar cada botão — o visual não muda, só a área tocável.
  - U3: diálogos viram bottom sheet no celular, com Cancelar/Salvar fixos embaixo.
  - U5: aviso "salvo" depois de cada gravação; a compra no cartão diz em que fatura entrou.
  - U6: só a linha em dois níveis (descrição inteira em cima). O detalhe em bottom sheet ao tocar
    na linha e o arrastar pra excluir ficaram de fora — o seletor de categoria na linha é regra
    do Explorer (edição inline obrigatória).
  - U11: "Sair" foi pra Configurações com confirmação; o espaço no cabeçalho ficou vago de
    propósito (dono: "o espaço fica vago enquanto isso").
  - U13: o dono pediu o rótulo de parcela "como fazemos em outros lugares"; o Explorer já tinha
    "cartão · parcela N/total", então o que faltava era dizer de que é a data: "compra …"/"venc. …".
  - U19: "N parcelas em aberto" conta a parcela do mês junto, pra bater com o "Atrasado N meses"
    da tela de Parcelamento Programado (que também conta o mês atual).
  - U20 (mover "Isento este mês" pro fim): o dono discordou — quando é usado o resto do formulário
    não importa, então faz sentido vir antes. Fica como está até decidirem.
- U13, ajuste no mesmo dia: o dono não gostou do prefixo "compra" na data das parcelas de cartão
  ("só a parte da parcela que colocamos já fica o suficiente"). Saiu; o "venc." dos relatórios
  ficou, porque ali a data é o vencimento da fatura e não a compra.

## 2026-12-21 — Auditoria mobile, segunda leva: U8, U14, U16, U18, F4 (sem migration)

- **U18**: o Explorador renderizava uma lista de cartões (celular) e uma tabela (desktop) ao mesmo
  tempo, uma escondida — selects e botões em dobro. Virou uma lista só em CSS grid; o dono: "se
  possível deixar só em um com layout responsivo seria muito melhor".
- **U14**: "Carregar mais" de 30 em 30. O dono pediu também no Dashboard e em Movimentações, então
  fica no próprio Explorador (os três usam ele).
- **U16**: além de 16 px e setas maiores, deslizar pro lado troca o mês. O gesto é ignorado perto da
  borda da tela (voltar do iOS), dentro de diálogos/campos e em áreas que rolam pro lado (gráficos
  dos relatórios).
- **U8**: só a parte "uma fatia só → só o número", que foi o que o dono pediu. Metas mantém o anel
  (é o progresso da meta).
- **F4**: a primeira versão trocava o texto dos valores na página por "R$ •••" (MutationObserver).
  Quebrou a hidratação do React no primeiro carregamento (o conteúdo é transmitido aos poucos e era
  mascarado antes de hidratar). Trocado pela CSS Custom Highlight API, que pinta uma tarja por cima
  sem tocar no DOM. O dono não usa, mas pediu pensando em outras pessoas.
- **F2**: descartado. O dono quase não preenche descrição — a subcategoria já diz o que é
  ("Combustível", "Delivery"); a descrição é opcional e o último campo.
- **F5** (lembretes de vencimento): o dono quer, mas fica pendente até resolver o e-mail de
  recuperação de senha no Supabase.
- **U7** (mesmo dia): a sugestão era juntar os filtros num botão "Filtros (2)" no celular. O dono não
  entendeu a proposta e pediu outra coisa: que os filtros de conta/cartão e categoria aceitem vários
  valores, como o de categorias do Dashboard. Feito em Dashboard (contas), Movimentações e Cartões
  (contas/cartões, categorias, subcategorias); os parâmetros da URL mantêm o nome antigo com ids
  separados por vírgula, então links antigos continuam valendo. O sheet não foi feito.
- **U7, segunda parte**: com o exemplo do "Editar filtros" do relatório o dono entendeu o botão e
  pediu nas três telas ("é um clique a mais mas entendi a parte de duas linhas"). Feito só abaixo de
  `sm:` — no computador sobra espaço e os filtros seguem em linha.
- **U12 → menu ordenável (21/12/2026)**: o dono recusou agrupar o "Mais" ("parece só mais clique")
  e pediu que cada usuário escolha a ordem das telas em Configurações, guardada na conta. Escolhido
  um `profiles.preferences jsonb` (migration 0047) em vez de uma tabela ou uma coluna por
  preferência: é uma lista curta lida junto do perfil, e a próxima preferência (ações rápidas do "+",
  F1) entra sem migration. Telas novas aparecem sozinhas no fim da ordem salva. O "+" ainda está em
  discussão — o dono quer deixar espaço pra um assistente de IA no futuro.
- **F1 descartado (21/12/2026)**: o "+" flutuante só ganharia um toque e ocuparia a tela o tempo todo.
  O lugar do botão flutuante fica guardado pra um futuro assistente de IA sobre os dados do usuário.
- **"Compra no cartão" em Movimentações (21/12/2026)**: o pedaço do F1 que valia a pena — lançar uma
  compra no cartão sem ir até Cartões — virou mais uma opção do "Nova movimentação" de
  Movimentações, reaproveitando o `PurchaseForm`. Nenhum botão novo na tela.
- **Movimentações com tudo (21/12/2026)**: a tela nasceu só com o que mexe em conta (a tabela
  `transactions`). O dono quis ver tudo ali, "como no dashboard": agora entram também as parcelas de
  cartão da fatura do mês, com a data da compra. A parte das parcelas foi separada de
  `getTransactionsFiltered` em `getCardInstallmentRows`, usada pelas duas telas.
- **Movimentações → Transações (21/12/2026)**: com a tela listando tudo (inclusive cartão), o dono
  renomeou a aba, o título e o botão pra "Transações" / "Nova transação". A primeira opção do seletor,
  que era "Movimentação", virou "Movimentações Bancárias" — deixa claro que é o que mexe em conta. Rota
  e código continuam `/transactions`; o "Nova movimentação" de Cartões não mudou.
- **Diálogos centralizados de novo (21/12/2026)**: o bottom sheet do U3 colou todo modal no fim da
  tela do celular; o dono viu como defeito e pediu de volta o centro. O que resolvia o U3 (o "Salvar"
  sumindo) era o rodapé fixo do `DialogActions`, que continua.
- **Área de toque sobreposta (21/12/2026)**: os 44px do U1 em ícones colados faziam a lixeira cobrir o
  lápis (tocar em editar abria excluir) em Metas, Dívidas, Receita Programada, Orçamentos, Contas e
  Configurações. Grupos de ícones ganharam mais espaço no toque e área de 36px (`hit-snug`). Em Cartões, no tablet,
  os 5 ícones por compra não cabiam afastados: tela de toque usa o menu "⋯" do celular.
- **Um seletor de tipo só (U4, 21/12/2026)**: "Nova transação" tinha dois campos de tipo. O dono topou
  juntar, desde que os labels não deixassem "Despesa" parecer cartão: virou "Despesa (conta ou
  dinheiro)", e "Movimentações bancárias" passou de opção a nome do grupo. Juros de conta e de cartão
  viraram uma opção só; crédito no cartão entrou na lista. Na calculadora de juros, editar o valor à
  mão limpa base e %. U2 encerrado: o que faltava já tinha sido resolvido por U3, U17 e pela compra no
  cartão em Transações.
  Depois de ver na tela, o dono preferiu só "Despesa": o separador dos grupos já faz o trabalho.
- **Créditos de cartão em Transações (21/12/2026)**: com "Lançar crédito no cartão" no seletor, o dono
  quis ver o crédito na lista também ("lá teremos todos os lançamentos praticamente"). Entram créditos
  avulsos e estornos integrais, pela fatura em que caem. Dashboard e relatórios não mudaram.
