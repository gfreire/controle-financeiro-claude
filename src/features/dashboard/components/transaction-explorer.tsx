"use client";

import { useState } from "react";
import { Card, CardTitle } from "@/components/ui/card";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { formatCurrency } from "@/lib/utils/currency";
import { displayDescription, installmentBadgeLabel } from "@/lib/utils/transaction-labels";
import { formatDate } from "@/lib/utils/date";
import { textIncludes } from "@/lib/utils/normalize";
import { EditableCategoryCell } from "./editable-category-cell";
import { DeleteTransactionButton } from "@/features/transactions/components/delete-transaction-button";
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
  const filtered = search ? transactions.filter((t) => textIncludes(`${t.description} ${t.category} ${t.account} ${t.destinationAccount ?? ""}`, search)) : transactions;

  return (
    <Card elevation="sm" className="gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle>Movimentações ({filtered.length})</CardTitle>
        <Input placeholder="Buscar..." value={search} onChange={(e) => setSearch(e.target.value)} className="h-8 w-40" />
      </div>

      {/* Mobile: a 6-column table (data/descrição/categoria/conta/valor/ações) never fits a
          phone screen — it forced a horizontal scroll inside a page that already scrolls
          vertically, which testing found most people never discover. Below `sm:` each row
          becomes a stacked card instead, mirroring the pattern already proven on the Cards
          page's installment list (line 1: data/descrição, valor, ações · line 2: categoria). */}
      <div className="flex flex-col divide-y divide-text/[0.08] sm:hidden">
        {filtered.map((t) => {
          // RESERVE/REDEEM (aporte/resgate de Meta) são geridos só pela tela de Metas — read-only aqui.
          const isGoalMovement = t.type === "RESERVE" || t.type === "REDEEM";
          const amount = amountDisplay(t);
          const actions =
            t.source === "transaction" && !isGoalMovement ? (
              <div className="flex shrink-0 items-center gap-1">
                {accounts && !isExemptRow(t) && (
                  <TransactionFormDialog accounts={accounts} categories={categories} transaction={t} />
                )}
                {t.type === "EXPENSE" && t.category !== "Estorno" && !isExemptRow(t) && (
                  <RefundTransactionDialog transactionId={t.id} description={t.description} amount={t.amount} />
                )}
                <DeleteTransactionButton transactionId={t.id} description={t.description} isCardPayment={t.type === "CREDIT_CARD_PAYMENT"} />
              </div>
            ) : (
              <span className="shrink-0 self-center text-xs opacity-40" title={isGoalMovement ? "Edite ou exclua pela tela de Metas" : "Edite ou exclua pela tela de Cartões"}>—</span>
            );
          return (
            <div key={`${t.source}-${t.id}`} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
              <div className="flex items-start justify-between gap-2">
                {/* Two levels (auditoria U6): the whole description on top, date · account · badges
                    below — the date no longer eats the start of the description. */}
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-sm">
                    {displayDescription(t) || <span className="opacity-40">Sem descrição</span>}
                  </p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-text/70">
                    <span className="tabular-nums">{rowDateLabel(t, installmentDate)}</span>
                    {t.account && <span aria-hidden>·</span>}
                    <AccountLabel t={t} />
                    {t.source === "installment" && <Badge variant="neutral">{installmentBadgeLabel(t)}</Badge>}
                    {t.paidBeforeSystem && <Badge variant="outline">paga antes do sistema</Badge>}
                    {t.type === "EXPENSE" && t.category === "Estorno" && <Badge variant="accent">estornado</Badge>}
                  </p>
                </div>
                <span className={`shrink-0 whitespace-nowrap text-sm font-medium tabular-nums ${amount.className}`}>
                  {amount.sign}
                  {formatCurrency(t.amount)}
                </span>
                {actions}
              </div>
              <EditableCategoryCell row={t} categories={categories} layout="row" />
            </div>
          );
        })}
        {filtered.length === 0 && <p className="py-8 text-center text-sm opacity-70">Nenhum lançamento encontrado.</p>}
      </div>

      {/* Tablet/desktop: the original table, with room for every column on one line. */}
      <div className="hidden sm:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Data</TableHead>
              <TableHead>Descrição</TableHead>
              <TableHead>Categoria</TableHead>
              <TableHead>Conta</TableHead>
              <TableHead className="text-right">Valor</TableHead>
              <TableHead className="w-8" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.map((t) => (
              <TableRow key={`${t.source}-${t.id}`}>
                <TableCell className="whitespace-nowrap text-xs opacity-70">{rowDateLabel(t, installmentDate)}</TableCell>
                <TableCell className="max-w-[220px] truncate">
                  {displayDescription(t) || <span className="opacity-40">Sem descrição</span>}
                  {t.source === "installment" && (
                    <Badge variant="neutral" className="ml-2">{installmentBadgeLabel(t)}</Badge>
                  )}
                  {t.paidBeforeSystem && (
                    <Badge variant="outline" className="ml-2">paga antes do sistema</Badge>
                  )}
                  {t.type === "EXPENSE" && t.category === "Estorno" && (
                    <Badge variant="accent" className="ml-2">estornado</Badge>
                  )}
                </TableCell>
                <TableCell><EditableCategoryCell row={t} categories={categories} /></TableCell>
                <TableCell className="whitespace-nowrap text-xs opacity-70">
                  <AccountLabel t={t} />
                </TableCell>
                <TableCell className={`whitespace-nowrap text-right tabular-nums font-medium ${amountDisplay(t).className}`}>
                  {amountDisplay(t).sign}
                  {formatCurrency(t.amount)}
                </TableCell>
                <TableCell>
                  {t.source === "transaction" && t.type !== "RESERVE" && t.type !== "REDEEM" ? (
                    <div className="flex items-center gap-1">
                      {accounts && !isExemptRow(t) && (
                        <TransactionFormDialog accounts={accounts} categories={categories} transaction={t} />
                      )}
                      {t.type === "EXPENSE" && t.category !== "Estorno" && !isExemptRow(t) && (
                        <RefundTransactionDialog transactionId={t.id} description={t.description} amount={t.amount} />
                      )}
                      <DeleteTransactionButton transactionId={t.id} description={t.description} isCardPayment={t.type === "CREDIT_CARD_PAYMENT"} />
                    </div>
                  ) : (
                    <span className="text-xs opacity-40" title={t.type === "RESERVE" || t.type === "REDEEM" ? "Edite ou exclua pela tela de Metas" : "Edite ou exclua pela tela de Cartões"}>—</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
            {filtered.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="py-8 text-center text-sm opacity-70">
                  Nenhum lançamento encontrado.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </Card>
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
