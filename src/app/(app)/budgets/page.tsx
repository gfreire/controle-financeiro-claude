import { getBudgets, getBudgetTree, getBudgetMonthWindow } from "@/services/budgets.service";
import { getFixedExpenses } from "@/services/fixed-expenses.service";
import { getRecurringIncomes } from "@/services/recurring-incomes.service";
import { getCategories } from "@/services/categories.service";
import { getAccounts } from "@/services/accounts.service";
import { getTransactionsFiltered } from "@/services/dashboard.service";
import { monthKey, todayIso, startOfMonth, endOfMonth } from "@/lib/utils/date";
import { cn } from "@/lib/utils/cn";
import { BudgetFormDialog } from "@/features/budgets/components/budget-form-dialog";
import { BudgetTreeEditor } from "@/features/budgets/components/budget-tree-editor";
import { BudgetTree } from "@/features/budgets/components/budget-tree";
import { FixedExpenseFormDialog } from "@/features/budgets/components/fixed-expense-form-dialog";
import { PayFixedExpenseDialog } from "@/features/budgets/components/pay-fixed-expense-dialog";
import { DeactivateBudgetButton } from "@/features/budgets/components/deactivate-budget-button";
import { DeleteFixedExpenseButton } from "@/features/budgets/components/delete-fixed-expense-button";
import { MonthNav } from "@/features/cards/components/month-nav";
import { CreditCard } from "lucide-react";
import { Card } from "@/components/ui/card";
import { HelpButton } from "@/components/ui/help-button";
import { CardTitleWithHelp } from "@/components/ui/help-hint";
import { RecurringIncomesSection } from "@/features/recurring-incomes/components/recurring-incomes-section";

export default async function BudgetsPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const resolvedSearchParams = await searchParams;
  const month = resolvedSearchParams.month ?? monthKey(todayIso());
  // Service calls need a full "YYYY-MM-DD" (startOfMonth/endOfMonth require a real day-of-month);
  // `month` itself stays "YYYY-MM" for the MonthNav/searchParams and window comparisons below.
  const monthDate = `${month}-01`;

  const [fixedExpenses, categories, accounts, monthWindow, recurringIncomes] = await Promise.all([
    getFixedExpenses(monthDate),
    getCategories(),
    getAccounts(),
    getBudgetMonthWindow(),
    getRecurringIncomes(monthDate),
  ]);
  const [tree, budgets, transactions] = await Promise.all([
    getBudgetTree(monthDate, fixedExpenses),
    getBudgets(monthDate),
    getTransactionsFiltered({ periodStart: startOfMonth(monthDate), periodEnd: endOfMonth(monthDate) }),
  ]);
  // AI_CONTEXT.md "Budgets": a budget goes on month after month; the current month and later
  // ones can be planned (a change applies from the month open on screen on), earlier months are
  // read-only history.
  const isEditableMonth = monthDate >= monthWindow.currentMonth;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h1 className="font-heading text-2xl font-semibold">Orçamentos e despesas programadas</h1>
          <HelpButton title="Orçamentos e despesas programadas">
            <p>Orçamento é um teto de gasto mensal por categoria — só serve de alerta, nunca bloqueia. Depois de criado, vale todo mês até você mudar.</p>
            <p>Mudar ou excluir vale do mês aberto em diante; os meses anteriores ficam como estavam (histórico).</p>
            <p>Despesa programada (aluguel, streaming) é um compromisso que empurra o orçamento da sua categoria pra cima automaticamente, dentro do período de início/fim que você definir.</p>
          </HelpButton>
        </div>
        <MonthNav />
      </div>

      {!isEditableMonth && (
        <p className="text-xs opacity-70">Mês passado — somente consulta. Para mudar um orçamento, abra o mês atual ou um mês à frente.</p>
      )}

      {/* Despesas programadas não pertencem a um mês específico (elas têm sua própria janela de
          início/fim, ver AI_CONTEXT.md "Despesas Programadas — janela de competência"), então
          "Nova despesa programada" fica sempre disponível — só as ações de orçamento em si
          dependem do mês estar na janela editável. Uma lista só (a árvore) em vez de abas
          separadas: despesa programada já aparece aninhada dentro da categoria/subcategoria
          dela, decidido 2026-08-08. */}
      <div className="flex flex-wrap justify-end gap-2">
        {isEditableMonth && <BudgetTreeEditor categories={categories} budgets={budgets} fixedExpenses={fixedExpenses} month={monthDate} />}
        <FixedExpenseFormDialog categories={categories} accounts={accounts} />
        {isEditableMonth && <BudgetFormDialog categories={categories} month={monthDate} />}
      </div>

      <Card elevation="sm" className="gap-3">
        <CardTitleWithHelp
          id="budgets.tree"
          helpTitle="Orçamentos por categoria"
          help={
            <>
              <p>Um teto de gasto mensal por categoria — só serve de alerta, nunca bloqueia. Vale todo mês até você mudar.</p>
              <p>Use &quot;Planejar orçamentos&quot; para preencher a árvore inteira de uma vez, ou &quot;Novo orçamento&quot; para uma linha só.</p>
            </>
          }
        >
          Orçamentos por categoria
        </CardTitleWithHelp>
        {tree.length === 0 ? (
          <p className="text-sm opacity-70">
            {isEditableMonth
              ? "Nenhum orçamento definido para este mês. Use os botões acima para planejar."
              : "Nenhum orçamento foi definido para este mês."}
          </p>
        ) : (
          <BudgetTree
            categories={tree}
            transactions={transactions}
            renderCategoryActions={
              isEditableMonth
                ? (c) => (
                    <div className="flex items-center gap-2 pointer-coarse:gap-6 hit-snug">
                      <BudgetFormDialog
                        categories={categories}
                        month={monthDate}
                        budget={{ id: c.budget!.id, categoryId: c.categoryId, subcategoryId: undefined, plannedAmount: c.budget!.plannedAmount }}
                      />
                      {/* A budget with direct fixed expenses can't be deleted, only raised — deleting it would orphan their floor (AI_CONTEXT.md "Budget hierarchy"). */}
                      {c.directFixedExpenses.length === 0 && (
                        <DeactivateBudgetButton budgetId={c.budget!.id} label={c.categoryName} month={monthDate} />
                      )}
                    </div>
                  )
                : undefined
            }
            renderSubcategoryActions={
              isEditableMonth
                ? (c, s) => (
                    <div className="flex items-center gap-2 pointer-coarse:gap-6 hit-snug">
                      <BudgetFormDialog
                        categories={categories}
                        month={monthDate}
                        budget={{ id: s.budgetId, categoryId: c.categoryId, subcategoryId: s.subcategoryId, plannedAmount: s.plannedAmount }}
                      />
                      {s.fixedExpenses.length === 0 && (
                        <DeactivateBudgetButton budgetId={s.budgetId} label={`${c.categoryName} · ${s.subcategoryName}`} month={monthDate} />
                      )}
                    </div>
                  )
                : undefined
            }
            renderFixedExpenseActions={(f) => (
              <div className="flex items-center gap-2 pointer-coarse:gap-6 hit-snug">
                <PayFixedExpenseDialog
                  expense={f}
                  accounts={accounts}
                  month={monthDate}
                  trigger={
                    <button
                      className={cn(
                        "p-1.5 -m-1.5",
                        f.isPaidThisMonth ? "text-success-600 hover:text-success-600/70" : "text-text/70 hover:text-accent"
                      )}
                      aria-label={f.isExemptThisMonth ? "Ver isenção" : f.isPaidThisMonth ? "Ver pagamento" : "Registrar pagamento"}
                    >
                      <CreditCard className="size-3.5" strokeWidth={1.5} />
                    </button>
                  }
                />
                <FixedExpenseFormDialog categories={categories} accounts={accounts} expense={f} />
                <DeleteFixedExpenseButton fixedExpenseId={f.id} name={f.name} />
              </div>
            )}
          />
        )}
      </Card>

      <RecurringIncomesSection incomes={recurringIncomes} categories={categories} accounts={accounts} month={monthDate} />
    </div>
  );
}
