import { getMonthMovements } from "@/services/transactions.service";
import { getAccounts } from "@/services/accounts.service";
import { getCardBalanceThroughMonth, getCardTotalCommitted } from "@/services/cards.service";
import { getCategories } from "@/services/categories.service";
import { startOfMonth, endOfMonth, monthKey, todayIso } from "@/lib/utils/date";
import { parseIdList } from "@/lib/utils/filter-groups";
import { TransactionFormDialog } from "@/features/transactions/components/transaction-form-dialog";
import { TransactionExplorer } from "@/features/dashboard/components/transaction-explorer";
import { MonthNav } from "@/features/transactions/components/month-nav";
import { TransactionFilters } from "@/features/transactions/components/transaction-filters";
import { HelpButton } from "@/components/ui/help-button";

export default async function TransactionsPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; type?: string; accountId?: string; categoryId?: string; subcategoryId?: string }>;
}) {
  const resolvedSearchParams = await searchParams;
  const month = resolvedSearchParams.month ?? monthKey(todayIso());
  const periodStart = startOfMonth(`${month}-01`);
  const periodEnd = endOfMonth(`${month}-01`);

  const [transactions, accounts, categories] = await Promise.all([
    getMonthMovements({
      periodStart,
      periodEnd,
      type: resolvedSearchParams.type as "INCOME" | "EXPENSE" | "TRANSFER" | "CREDIT_CARD_PAYMENT" | "RESERVE" | "REDEEM" | undefined,
      accountIds: parseIdList(resolvedSearchParams.accountId),
      categoryIds: parseIdList(resolvedSearchParams.categoryId),
      subcategoryIds: parseIdList(resolvedSearchParams.subcategoryId),
    }),
    getAccounts(),
    getCategories(),
  ]);

  // "Pagar Fatura" suggestion in the "Nova movimentação" picker — same figure as /cards uses
  // (CardSummaryDTO.usedThroughCurrentMonth), anchored to today's real month.
  const todayMonth = monthKey(todayIso());
  // cardTotals: the "Compra no cartão" option's over-limit warning — same figure as /cards.
  const cards = accounts.filter((a) => a.type === "CREDIT_CARD");
  const [statementBalances, cardTotals] = await Promise.all([
    Promise.all(cards.map(async (c) => [c.id, await getCardBalanceThroughMonth(c.id, todayMonth)] as const)).then(Object.fromEntries) as Promise<Record<string, number>>,
    Promise.all(cards.map(async (c) => [c.id, await getCardTotalCommitted(c.id)] as const)).then(Object.fromEntries) as Promise<Record<string, number>>,
  ]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h1 className="font-heading text-2xl font-semibold">Transações</h1>
          <HelpButton title="Transações">
            <p>Tudo do mês num lugar só — receitas, despesas, transferências e o que cai na fatura do mês: compras no cartão (com a data da compra e a parcela), créditos e estornos.</p>
            <p>Categoria e descrição podem ser editadas direto na lista. Pra editar valor, parcelas ou excluir uma compra no cartão, use a tela Cartões.</p>
          </HelpButton>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <MonthNav />
          <TransactionFormDialog accounts={accounts} categories={categories} statementBalances={statementBalances} cardTotals={cardTotals} />
        </div>
      </div>
      <TransactionFilters accounts={accounts} categories={categories} />
      <TransactionExplorer transactions={transactions} categories={categories} accounts={accounts} />
    </div>
  );
}
