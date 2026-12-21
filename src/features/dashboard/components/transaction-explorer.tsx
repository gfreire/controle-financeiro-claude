"use client";

import { useState } from "react";
import { Card, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { formatCurrency } from "@/lib/utils/currency";
import { displayDescription, installmentBadgeLabel } from "@/lib/utils/transaction-labels";
import { formatDate } from "@/lib/utils/date";
import { textIncludes } from "@/lib/utils/normalize";
import { EditableCategoryCell } from "./editable-category-cell";
import { DeleteTransactionButton } from "@/features/transactions/components/delete-transaction-button";
import { DeleteCardCreditButton } from "@/features/cards/components/delete-card-credit-button";
import { TransactionFormDialog } from "@/features/transactions/components/transaction-form-dialog";
import { RefundTransactionDialog } from "@/features/transactions/components/refund-transaction-dialog";
import { AccountTypeIcon } from "@/components/ui/account-type-icon";
import type { AccountDTO, CategoryDTO, TransactionViewDTO } from "@/types/dto";

/** Sign + color of the amount. A TRANSFER just moves money between the user's own accounts —
 *  neither inflow nor outflow — so it's shown unsigned in the neutral text color (yellow was
 *  rejected: it reads as a warning). A RESERVE (aporte para meta) isn't an expense either, just
 *  money set aside — unsigned in the Metas blue (--color-accent-500), same as every other
 *  "guardado em metas" figure. A CREDIT_CARD_PAYMENT stays red "-" on purpose: user's call,
 *  it's real money leaving the account. */
/** "Isento este mês" de uma Despesa Programada (migration 0043): the DB only accepts amount 0 on an
 *  `is_exempt` EXPENSE, so a zero EXPENSE row IS an exemption. Shown unsigned/neutral; no edit or
 *  refund (there's nothing to edit or refund) — only delete, which undoes the exemption. */
function isExemptRow(t: TransactionViewDTO): boolean {
  return t.source === "transaction" && t.type === "EXPENSE" && t.amount === 0;
}

function amountDisplay(t: TransactionViewDTO): { sign: string; className: string } {
  if (isExemptRow(t)) return { sign: "", className: "text-text/70" };
  if (t.type === "TRANSFER") return { sign: "", className: "text-text" };
  if (t.type === "RESERVE") return { sign: "", className: "text-accent-500" };
  if (t.type === "INCOME" || t.type === "REDEEM") return { sign: "+", className: "text-success-600" };
  return { sign: "-", className: "text-danger-600" };
}

/** Rows with both sides (TRANSFER, CREDIT_CARD_PAYMENT) show origin on top and "→ destination" below. */
function AccountLabel({ t }: { t: TransactionViewDTO }) {
  if (!t.account) return null;
  return (
    <span className="inline-flex flex-col gap-0.5">
      <span className="inline-flex items-center gap-1">
        {t.accountType && <AccountTypeIcon type={t.accountType} className="size-3" />}
        {t.account}
      </span>
      {t.destinationAccount && (
        <span className="inline-flex items-center gap-1">
          <span aria-label="para">→</span>
          {t.destinationAccountType && <AccountTypeIcon type={t.destinationAccountType} className="size-3" />}
          {t.destinationAccount}
        </span>
      )}
    </span>
  );
}

export function TransactionExplorer({
  transactions,
  categories,
  accounts,
  installmentDate = "purchase",
}: {
  transactions: TransactionViewDTO[];
  categories: CategoryDTO[];
  /** Optional — needed only to power the full-edit dialog (amount/date/description/account) on `source: "transaction"` rows. Omit where accounts aren't already loaded and only inline category editing is needed. */
  accounts?: AccountDTO[];
  /** What a card-installment row's `date` is: the purchase date (dashboard / Movimentações) or the
   *  invoice due date (reports, `installmentDate: "due"`). Only "due" adds a prefix ("venc."). */
  installmentDate?: "purchase" | "due";
}) {
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const filtered = search ? transactions.filter((t) => textIncludes(`${t.description} ${t.category} ${t.account} ${t.destinationAccount ?? ""}`, search)) : transactions;
  const visible = filtered.slice(0, limit);
  const remaining = filtered.length - visible.length;

  return (
    <Card elevation="sm" className="gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle>Transações ({filtered.length})</CardTitle>
        <Input
          placeholder="Buscar..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setLimit(PAGE_SIZE);
          }}
          className="h-8 w-40"
        />
      </div>

      {/* One list for every width (auditoria U18 — there used to be a mobile card list AND a
          desktop table in the HTML, one hidden, doubling every select and button). Each row is a
          CSS grid: below `sm:` a two-level card (description + amount + actions on top, the
          category selects below, via `order`); from `sm:` up the same elements line up as table
          columns under the header. Only the date/account text is repeated (tiny spans). */}
      <div role="table" aria-label="Transações" className="flex flex-col divide-y divide-text/[0.08]">
        <div role="row" className={`hidden pb-2 text-xs font-medium uppercase tracking-wide text-text/70 sm:grid ${ROW_GRID}`}>
          <span role="columnheader">Data</span>
          <span role="columnheader">Descrição</span>
          <span role="columnheader">Categoria</span>
          <span role="columnheader">Conta</span>
          <span role="columnheader" className="text-right">Valor</span>
          <span role="columnheader"><span className="sr-only">Ações</span></span>
        </div>
        {visible.map((t) => (
          <ExplorerRow key={`${t.source}-${t.id}`} t={t} categories={categories} accounts={accounts} installmentDate={installmentDate} />
        ))}
        {filtered.length === 0 && <p className="py-8 text-center text-sm opacity-70">Nenhum lançamento encontrado.</p>}
      </div>

      {remaining > 0 && (
        <Button variant="secondary" className="self-center" onClick={() => setLimit((n) => n + PAGE_SIZE)}>
          Carregar mais ({Math.min(remaining, PAGE_SIZE)} de {remaining} restantes)
        </Button>
      )}
    </Card>
  );
}

/** Rows shown at first and per "Carregar mais" (auditoria U14). */
const PAGE_SIZE = 30;

/** Desktop column template, shared by the header and every row so they line up. */
const ROW_GRID =
  "sm:grid-cols-[5.5rem_minmax(0,2fr)_minmax(9rem,1.4fr)_minmax(0,1fr)_7.5rem_6.5rem] sm:items-center sm:gap-x-3";

function ExplorerRow({
  t,
  categories,
  accounts,
  installmentDate,
}: {
  t: TransactionViewDTO;
  categories: CategoryDTO[];
  accounts?: AccountDTO[];
  installmentDate: "purchase" | "due";
}) {
  // RESERVE/REDEEM (aporte/resgate de Meta) são geridos só pela tela de Metas — read-only aqui.
  const isGoalMovement = t.type === "RESERVE" || t.type === "REDEEM";
  const amount = amountDisplay(t);
  const dateLabel = rowDateLabel(t, installmentDate);

  return (
    <div role="row" className={`grid grid-cols-[minmax(0,1fr)_auto_auto] gap-x-2 gap-y-2 py-3 first:pt-0 last:pb-0 sm:first:pt-3 ${ROW_GRID}`}>
      <span role="cell" className="hidden whitespace-nowrap text-xs tabular-nums text-text/70 sm:block">
        {dateLabel}
      </span>

      <div role="cell" className="order-1 min-w-0 sm:order-none">
        <p className="line-clamp-2 text-sm sm:line-clamp-1">
          {displayDescription(t) || <span className="opacity-40">Sem descrição</span>}
        </p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-text/70">
          <span className="tabular-nums sm:hidden">{dateLabel}</span>
          <span className="sm:hidden">
            <AccountLabel t={t} />
          </span>
          {t.source === "installment" && <Badge variant="neutral">{installmentBadgeLabel(t)}</Badge>}
          {t.source === "credit" && <Badge variant="neutral">cartão</Badge>}
          {t.paidBeforeSystem && <Badge variant="outline">paga antes do sistema</Badge>}
          {t.type === "EXPENSE" && t.category === "Estorno" && <Badge variant="accent">estornado</Badge>}
        </p>
      </div>

      <div role="cell" className="order-4 col-span-3 sm:order-none sm:col-span-1">
        <EditableCategoryCell row={t} categories={categories} layout="responsive" />
      </div>

      <span role="cell" className="hidden text-xs text-text/70 sm:block">
        <AccountLabel t={t} />
      </span>

      <span role="cell" className={`order-2 whitespace-nowrap text-right text-sm font-medium tabular-nums sm:order-none ${amount.className}`}>
        {amount.sign}
        {formatCurrency(t.amount)}
      </span>

      <div role="cell" className="order-3 flex items-start justify-end sm:order-none sm:items-center">
        {t.source === "transaction" && !isGoalMovement ? (
          <div className="flex shrink-0 items-center gap-1">
            {accounts && !isExemptRow(t) && <TransactionFormDialog accounts={accounts} categories={categories} transaction={t} />}
            {t.type === "EXPENSE" && t.category !== "Estorno" && !isExemptRow(t) && (
              <RefundTransactionDialog transactionId={t.id} description={t.description} amount={t.amount} />
            )}
            <DeleteTransactionButton transactionId={t.id} description={t.description} isCardPayment={t.type === "CREDIT_CARD_PAYMENT"} />
          </div>
        ) : t.source === "credit" && !t.purchaseId ? (
          <div className="p-2.5">
            <DeleteCardCreditButton creditId={t.id} description={t.description} />
          </div>
        ) : (
          <span className="text-xs opacity-40" title={isGoalMovement ? "Edite ou exclua pela tela de Metas" : "Edite ou exclua pela tela de Cartões"}>
            —
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * In reports a card installment's date is its invoice due date, not when it was bought, so it
 * gets a "venc." prefix. The purchase date (dashboard / Movimentações) goes unprefixed: the
 * "cartão · parcela N/total" badge already says what the row is (owner's call, 2026-12-21).
 */
function rowDateLabel(t: TransactionViewDTO, installmentDate: "purchase" | "due"): string {
  if (t.source !== "installment" || installmentDate === "purchase") return formatDate(t.date);
  return `venc. ${formatDate(t.date)}`;
}
