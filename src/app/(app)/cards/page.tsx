import { getAccounts } from "@/services/accounts.service";
import { getCategories } from "@/services/categories.service";
import { getCardBalanceThroughMonth, getCardCredits, getCardInstallments, getCardMonthlyEvolution, getCardPurchases, getCardSummary, getCardTotalCommitted, getDefaultCardsMonth } from "@/services/cards.service";
import { Card, CardKicker, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { InvoicePaidBadge } from "@/components/ui/invoice-paid-badge";
import { formatCurrency } from "@/lib/utils/currency";
import { startOfMonth, endOfMonth, formatMonthLabel, formatDate, monthKey, todayIso } from "@/lib/utils/date";
import { toPercentage } from "@/lib/utils/number";
import { PurchaseFormDialog } from "@/features/cards/components/purchase-form-dialog";
import { CardMovementDialog } from "@/features/cards/components/card-movement-dialog";
import { DeleteCardCreditButton } from "@/features/cards/components/delete-card-credit-button";
import { InvoiceMenu } from "@/features/cards/components/invoice-menu";
import { DeletePurchaseButton } from "@/features/cards/components/delete-purchase-button";
import { RefundPurchaseDialog } from "@/features/cards/components/refund-purchase-dialog";
import { AdvanceInstallmentsDialog } from "@/features/cards/components/advance-installments-dialog";
import { InstallmentScheduleDialog } from "@/features/cards/components/installment-schedule-dialog";
import { MonthNav } from "@/features/cards/components/month-nav";
import { CardFilters } from "@/features/cards/components/card-filters";
import { CardEvolutionChart } from "@/features/cards/components/card-evolution-chart";
import { CardExpenseDonut } from "@/features/cards/components/card-expense-donut";
import { EditableCategoryCell } from "@/features/dashboard/components/editable-category-cell";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { CreditCard, Pencil } from "lucide-react";
import { textIncludes } from "@/lib/utils/normalize";
import { HelpButton } from "@/components/ui/help-button";

export default async function CardsPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; cardId?: string; categoryId?: string; subcategoryId?: string; q?: string; purchaseType?: string; evoCategories?: string }>;
}) {
  const resolvedSearchParams = await searchParams;
  const { cardId, categoryId, subcategoryId, q, evoCategories } = resolvedSearchParams;
  // "Todas as compras" (absent) / "À vista" (single, 1x) / "Parceladas" (installment, 2x+).
  // List-only filter, like categoryId/q — never changes the invoice figures or charts.
  const purchaseType = resolvedSearchParams.purchaseType === "single" || resolvedSearchParams.purchaseType === "installment"
    ? resolvedSearchParams.purchaseType
    : undefined;

  const [month, accounts, categories] = await Promise.all([
    resolvedSearchParams.month ? Promise.resolve(resolvedSearchParams.month) : getDefaultCardsMonth(),
    getAccounts(),
    getCategories(),
  ]);
  const allCards = accounts.filter((a) => a.type === "CREDIT_CARD");
  const cards = cardId ? allCards.filter((c) => c.id === cardId) : allCards;
  const payerAccounts = accounts.filter((a) => a.type !== "CREDIT_CARD");

  // Passed to PurchaseFormDialog's over-limit warning — the correct "used against the limit"
  // figure (excludes paid_before_system installments), unlike AccountDTO.balance.
  const todayMonth = monthKey(todayIso());
  const [cardTotals, statementBalances] = await Promise.all([
    Promise.all(allCards.map(async (c) => [c.id, await getCardTotalCommitted(c.id)] as const)).then(Object.fromEntries) as Promise<Record<string, number>>,
    // "Pagar Fatura" suggestion inside the "Nova movimentação" picker — same figure as
    // CardSummaryDTO.usedThroughCurrentMonth, but for every card (not just the filtered ones).
    Promise.all(allCards.map(async (c) => [c.id, await getCardBalanceThroughMonth(c.id, todayMonth)] as const)).then(Object.fromEntries) as Promise<Record<string, number>>,
  ]);

  const evolutionCategoryIds = evoCategories ? evoCategories.split(",").filter(Boolean) : undefined;
  const cardEvolution = await getCardMonthlyEvolution(
    cards.map((c) => c.id),
    month,
    evolutionCategoryIds
  );

  const periodStart = startOfMonth(`${month}-01`);
  const periodEnd = endOfMonth(`${month}-01`);

  // Computed once here and reused by both the "gastos por cartão" donut and each card's own
  // header below, instead of calling getCardSummary twice per card.
  const cardSummaries = await Promise.all(
    cards.map(async (card) => ({ account: card, summary: await getCardSummary(card.id, month, card.creditLimit ?? null) }))
  );
  const summaryByCardId = new Map(cardSummaries.map(({ account, summary }) => [account.id, summary]));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h1 className="font-heading text-2xl font-semibold">Cartões</h1>
          <HelpButton title="Cartões">
            <p>Compras parceladas e a fatura de cada cartão. O que importa pro cartão é a competência da parcela, não a data da compra.</p>
            <p>Cada parcela pode ser editada, estornada ou antecipada individualmente. &quot;Pagar fatura&quot; registra o pagamento numa conta de verdade.</p>
          </HelpButton>
        </div>
        <div className="flex items-center gap-2">
          <MonthNav month={month} />
          <CardMovementDialog cards={allCards} cardTotals={cardTotals} statementBalances={statementBalances} payerAccounts={payerAccounts} categories={categories} />
        </div>
      </div>

      <CardFilters cards={allCards} categories={categories} />

      {allCards.length > 0 && (
        <div className="flex flex-col gap-4">
          <CardEvolutionChart data={cardEvolution} categories={categories} />
          <CardExpenseDonut cardEntries={cardSummaries} />
        </div>
      )}

      {allCards.length === 0 ? (
        <Card frame={false} className="items-center gap-2 p-6 text-center">
          <CreditCard className="size-6 text-accent" strokeWidth={1.5} />
          <p className="text-sm opacity-70">Nenhum cartão cadastrado ainda.</p>
          <Button asChild size="sm"><Link href="/accounts?newAccountType=CREDIT_CARD">Criar cartão de crédito</Link></Button>
        </Card>
      ) : (
        <div className="flex flex-col gap-4">
          {await Promise.all(
            cards.map(async (card) => {
              const [installmentsRaw, purchases, creditsRaw] = await Promise.all([
                getCardInstallments(card.id, { periodStart, periodEnd }),
                getCardPurchases(card.id),
                getCardCredits(card.id, month),
              ]);
              // `month` here is the page's viewed/filtered month — drives `currentMonthInvoice`.
              // `usedThroughCurrentMonth`/`overdueAmount` inside stay anchored to today regardless.
              const summary = summaryByCardId.get(card.id)!;
              const purchaseById = new Map(purchases.map((p) => [p.id, p]));
              const installments = installmentsRaw.filter((r) => {
                const purchase = purchaseById.get(r.purchaseId);
                if (categoryId && purchase?.categoryId !== categoryId) return false;
                if (subcategoryId && purchase?.subcategoryId !== subcategoryId) return false;
                if (purchaseType === "single" && r.totalInstallments > 1) return false;
                if (purchaseType === "installment" && r.totalInstallments <= 1) return false;
                if (q) {
                  const description = r.description || purchase?.subcategoryName || purchase?.categoryName || "";
                  if (!textIncludes(description, q)) return false;
                }
                return true;
              });
              // Credits (standalone "Lançar crédito" + full purchase refunds) on this invoice — shown
              // in green. A category/subcategory or purchase-type filter hides them (they aren't purchases).
              const credits = categoryId || subcategoryId || purchaseType ? [] : creditsRaw.filter((c) => !q || textIncludes(c.description, q));
              // Against-the-limit usage must include future not-yet-due installments too — see
              // `getCardTotalCommitted`'s comment for why `usedThroughCurrentMonth` alone undercounts it.
              const usagePercent = summary.creditLimit ? toPercentage(summary.totalCommitted, summary.creditLimit) : null;

              return (
                <Card key={card.id} elevation="sm" className="gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <CardKicker className="flex items-center gap-1">
                        <CreditCard className="size-3" strokeWidth={1.5} />
                        Fecha dia {card.closingDay} · vence dia {card.dueDay}
                      </CardKicker>
                      <CardTitle>{card.name}</CardTitle>
                      <div className="flex items-baseline gap-1">
                        <span className={`text-xl font-semibold tabular-nums ${usagePercent !== null && usagePercent >= 90 ? "text-danger-600" : ""}`}>
                          {formatCurrency(summary.totalCommitted)}
                        </span>
                        {summary.creditLimit !== null && (
                          <>
                            <span className="text-sm opacity-60 tabular-nums">/ {formatCurrency(summary.creditLimit)}</span>
                            <span className="text-sm opacity-60 tabular-nums">({formatCurrency(Math.max(0, summary.creditLimit - summary.totalCommitted))})</span>
                          </>
                        )}
                      </div>
                      {summary.creditLimit !== null && (
                        <div className="mt-1 h-1.5 w-40 bg-neutral-200">
                          <div className={usagePercent !== null && usagePercent >= 90 ? "h-full bg-danger-500" : "h-full bg-accent"} style={{ width: `${usagePercent ?? 0}%` }} />
                        </div>
                      )}
                      <div className="mt-2 flex flex-col gap-1 text-xs opacity-70">
                        <div className="flex flex-wrap items-center gap-2">
                          <span>Fatura de {formatMonthLabel(month)}: <strong className="tabular-nums">{formatCurrency(summary.currentMonthInvoice)}</strong></span>
                          <InvoicePaidBadge invoiceAmount={summary.currentMonthInvoice} paidAmount={summary.currentMonthPaidAmount} />
                          {summary.overdueAmount > 0 && (
                            <Badge variant="danger">Em atraso: {formatCurrency(summary.overdueAmount)}</Badge>
                          )}
                        </div>
                        {summary.openInvoiceMonth !== month && (
                          <div className="flex flex-wrap items-center gap-2">
                            <span>Fatura aberta ({formatMonthLabel(summary.openInvoiceMonth)}): <strong className="tabular-nums">{formatCurrency(summary.openInvoiceAmount)}</strong></span>
                          </div>
                        )}
                        {summary.creditBalance > 0 && (
                          <div className="flex flex-wrap items-center gap-2 text-success-600">
                            <span>Saldo a favor: <strong className="tabular-nums">{formatCurrency(summary.creditBalance)}</strong> — abate as próximas faturas</span>
                          </div>
                        )}
                      </div>
                    </div>
                    <InvoiceMenu
                      card={card}
                      payerAccounts={payerAccounts}
                      statementBalance={summary.usedThroughCurrentMonth}
                    />
                  </div>

                  {installments.length === 0 && credits.length === 0 ? (
                    <p className="text-xs opacity-50">Sem compras neste mês.</p>
                  ) : (
                    <div className="flex flex-col divide-y divide-neutral-200">
                      {credits.map((c) => (
                        <div key={c.id} className="flex items-center gap-3 py-2.5">
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm">
                              <span className="tabular-nums opacity-60">{formatDate(c.date)}</span> - {c.description}
                            </p>
                            <p className="text-xs opacity-50">{c.categoryName || "Crédito"}</p>
                          </div>
                          <div className="w-24 shrink-0 text-right text-sm font-medium tabular-nums text-success-600">
                            +{formatCurrency(c.amount)}
                          </div>
                          <div className="hidden w-40 shrink-0 sm:block" />
                          <div className="flex w-20 shrink-0 items-center justify-end gap-2">
                            {!c.purchaseId && <DeleteCardCreditButton creditId={c.id} description={c.description} />}
                          </div>
                        </div>
                      ))}
                      {installments.map((r) => {
                        const purchase = purchaseById.get(r.purchaseId);
                        const description =
                          r.description || purchase?.subcategoryName || purchase?.categoryName || "Gasto com cartão";
                        const editActions = purchase && (
                          <>
                            <PurchaseFormDialog
                              cards={cards}
                              cardTotals={cardTotals}
                              categories={categories}
                              purchase={purchase}
                              trigger={
                                <button className="p-1.5 -m-1.5 text-text/40 hover:text-accent" aria-label="Editar compra">
                                  <Pencil className="size-3.5" strokeWidth={1.5} />
                                </button>
                              }
                            />
                            {!purchase.refundedAt && purchase.remainingUnbilledAmount > 0 && (
                              <AdvanceInstallmentsDialog purchase={purchase} />
                            )}
                            {!purchase.refundedAt && purchase.installmentsCount > 1 && (
                              <InstallmentScheduleDialog purchase={purchase} />
                            )}
                            {!purchase.refundedAt && <RefundPurchaseDialog purchase={purchase} />}
                            <DeletePurchaseButton purchaseId={purchase.id} description={purchase.description} />
                          </>
                        );
                        const categoryRow = {
                          id: r.id,
                          source: "installment" as const,
                          purchaseId: r.purchaseId,
                          type: "EXPENSE" as const,
                          categoryId: purchase?.categoryId ?? null,
                          subcategoryId: purchase?.subcategoryId ?? null,
                        };
                        return (
                          <div key={r.id} className="py-2.5">
                            {/* Mobile-only: linha 1 = data/descrição+parcela | valor | ações; linha 2 = categoria | subcategoria */}
                            <div className="flex flex-col gap-2 sm:hidden">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-sm">
                                    <span className="tabular-nums opacity-60">{formatDate(r.purchaseDate)}</span> - {description}
                                  </p>
                                  <p className="text-xs tabular-nums opacity-50">
                                    {r.installmentNumber}/{r.totalInstallments}
                                    {r.paidBeforeSystem && <Badge variant="outline" className="ml-2">paga antes do sistema</Badge>}
                                    {purchase?.refundedAt && <Badge variant="accent" className="ml-2">estornada</Badge>}
                                  </p>
                                </div>
                                <span className="shrink-0 text-sm font-medium tabular-nums">{formatCurrency(r.amount)}</span>
                                <div className="flex w-20 shrink-0 items-center justify-end gap-2">{editActions}</div>
                              </div>
                              <EditableCategoryCell row={categoryRow} categories={categories} layout="row" />
                            </div>

                            {/* Desktop/tablet: linha única */}
                            <div className="hidden items-center gap-3 sm:flex">
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-sm">
                                  <span className="tabular-nums opacity-60">{formatDate(r.purchaseDate)}</span> - {description}
                                </p>
                                <p className="text-xs tabular-nums opacity-50">
                                  {r.installmentNumber}/{r.totalInstallments}
                                  {r.paidBeforeSystem && <Badge variant="outline" className="ml-2">paga antes do sistema</Badge>}
                                  {purchase?.refundedAt && <Badge variant="accent" className="ml-2">estornada</Badge>}
                                </p>
                              </div>
                              <div className="w-24 shrink-0 text-right text-sm font-medium tabular-nums">
                                {formatCurrency(r.amount)}
                              </div>
                              <div className="w-40 shrink-0">
                                <EditableCategoryCell row={categoryRow} categories={categories} />
                              </div>
                              <div className="flex w-20 shrink-0 items-center justify-end gap-2">{editActions}</div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </Card>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
