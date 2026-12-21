"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Dialog, DialogContent, DialogTitle, DialogActions, DialogTrigger, DialogClose } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Field, Label, Input, Textarea, FieldError } from "@/components/ui/input";
import { CategorySelect, SubcategorySelect } from "@/features/categories/components/category-select";
import { AccountSelect, AccountBalanceHint } from "@/components/ui/account-select";
import { Plus, Pencil } from "lucide-react";
import { BalanceAdjustForm } from "@/features/accounts/components/balance-adjust-dialog";
import { InterestForm } from "@/features/accounts/components/interest-dialog";
import { PaymentForm } from "@/features/cards/components/payment-form-dialog";
import { PurchaseForm } from "@/features/cards/components/purchase-form-dialog";
import { createTransactionAction, updateTransactionAction } from "../actions";
import { transactionSchema, type TransactionType } from "@/lib/validations/transactions";
import { todayIso } from "@/lib/utils/date";
import type { AccountDTO, CategoryDTO, TransactionViewDTO } from "@/types/dto";
import { useNegativeBalanceGuard } from "@/components/providers/negative-balance-confirm";
import { showToast } from "@/components/providers/toast";
import { forget, recallId, remember } from "@/lib/utils/form-memory";

const NONE = "NONE";

type MovementKind = "TRANSACTION" | "CARD_PURCHASE" | "YIELD" | "INTEREST" | "RECONCILE" | "CARD_PAYMENT";

const KIND_LABEL: Record<MovementKind, string> = {
  TRANSACTION: "Movimentação",
  // The Cards page's purchase form, so a card purchase doesn't need a trip to /cards (the useful
  // half of audit F1, without a floating button). It has its own card picker.
  CARD_PURCHASE: "Compra no cartão",
  YIELD: "Informar Rendimento",
  INTEREST: "Lançar Juros",
  RECONCILE: "Ajustar Saldo",
  CARD_PAYMENT: "Pagar Fatura",
};

/** Accounts each shortcut accepts — the same rule as the account card's menu: "Informar
 * Rendimento"/"Lançar Juros" are BANK-only, "Ajustar Saldo" is CASH + BANK, "Pagar Fatura" picks a card. */
function eligibleAccounts(kind: MovementKind, accounts: AccountDTO[]): AccountDTO[] {
  if (kind === "RECONCILE") return accounts.filter((a) => a.type === "CASH" || a.type === "BANK");
  if (kind === "CARD_PAYMENT" || kind === "CARD_PURCHASE") return accounts.filter((a) => a.type === "CREDIT_CARD");
  return accounts.filter((a) => a.type === "BANK");
}

export function TransactionFormDialog({
  accounts,
  categories: initialCategories,
  transaction,
  statementBalances = {},
  cardTotals = {},
}: {
  accounts: AccountDTO[];
  categories: CategoryDTO[];
  /** cardId -> getCardBalanceThroughMonth(cardId, today's month) — the "Pagar Fatura" suggestion (create mode only). */
  statementBalances?: Record<string, number>;
  /** cardId -> getCardTotalCommitted(cardId) — the purchase form's soft over-limit warning (create mode only). */
  cardTotals?: Record<string, number>;
  /** When set, the dialog edits this transaction instead of creating a new one — trigger becomes a pencil icon on the row. */
  transaction?: TransactionViewDTO;
}) {
  const isEdit = !!transaction;
  // A "Pagamento de Cartão" row edits through the Pagar fatura form (conta pagadora, valor, data),
  // which keeps its card_payments row in step — never through the plain INCOME/EXPENSE/TRANSFER form.
  const isCardPaymentEdit = transaction?.type === "CREDIT_CARD_PAYMENT";
  const editedCard = isCardPaymentEdit ? accounts.find((a) => a.id === transaction?.destinationAccountId) : undefined;
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<MovementKind>("TRANSACTION");
  const [accountId, setAccountId] = useState("");
  const close = () => setOpen(false);

  const kindAccounts = eligibleAccounts(kind, accounts);
  const selectedAccount = kindAccounts.find((a) => a.id === accountId);

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (next) setKind("TRANSACTION");
  }

  function handleKindChange(next: MovementKind) {
    setKind(next);
    setAccountId(eligibleAccounts(next, accounts)[0]?.id ?? "");
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        {isEdit ? (
          // Real padding, no negative margin — see delete-transaction-button.tsx for why: this
          // sits alongside estornar/excluir, and an expanded-but-overlapping hit zone would let
          // taps meant for this button land on a more destructive neighbor instead.
          <button className="p-2.5 text-text/70 hover:text-accent" aria-label="Editar lançamento">
            <Pencil className="size-3.5" strokeWidth={1.5} />
          </button>
        ) : (
          // Short label on phones: next to the month picker + "Hoje" the full one didn't fit in 375px.
          <Button size="sm" aria-label="Nova movimentação">
            <Plus className="size-3.5" strokeWidth={1.5} /> <span className="sm:hidden">Nova</span><span className="hidden sm:inline">Nova movimentação</span>
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>{isCardPaymentEdit ? "Editar pagamento de fatura" : isEdit ? "Editar movimentação" : "Nova movimentação"}</DialogTitle>

        {!isEdit && (
          <Field>
            <Label>Tipo de movimentação</Label>
            <Select value={kind} onValueChange={(v) => handleKindChange(v as MovementKind)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {(Object.keys(KIND_LABEL) as MovementKind[])
                  .filter((k) => k !== "CARD_PURCHASE" || eligibleAccounts(k, accounts).length > 0)
                  .map((k) => <SelectItem key={k} value={k}>{KIND_LABEL[k]}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
        )}

        {kind !== "TRANSACTION" && kind !== "CARD_PURCHASE" && (
          <Field>
            <Label>{kind === "CARD_PAYMENT" ? "Cartão" : "Conta"}</Label>
            <AccountSelect accounts={kindAccounts} value={accountId} onChange={setAccountId} />
            {kindAccounts.length === 0 && <p className="mt-1 text-xs opacity-70">Nenhuma conta elegível.</p>}
          </Field>
        )}

        {isCardPaymentEdit && editedCard && (
          <PaymentForm
            card={editedCard}
            payerAccounts={accounts.filter((a) => a.type !== "CREDIT_CARD")}
            payment={{ transactionId: transaction.id, accountId: transaction.originAccountId ?? "", amount: transaction.amount, date: transaction.date }}
            onDone={close}
          />
        )}
        {isCardPaymentEdit && !editedCard && <p className="text-sm opacity-70">O cartão deste pagamento não está mais ativo.</p>}
        {kind === "TRANSACTION" && !isCardPaymentEdit && <TransactionForm accounts={accounts} categories={initialCategories} transaction={transaction} onDone={close} />}
        {kind === "CARD_PURCHASE" && (
          <PurchaseForm cards={kindAccounts} cardTotals={cardTotals} categories={initialCategories} onDone={close} />
        )}
        {/* key remounts the form on an account switch, so its state follows the newly picked account. */}
        {kind === "YIELD" && selectedAccount && <BalanceAdjustForm key={selectedAccount.id} account={selectedAccount} mode="yield" onDone={close} />}
        {kind === "INTEREST" && selectedAccount && <InterestForm key={selectedAccount.id} account={selectedAccount} onDone={close} />}
        {kind === "RECONCILE" && selectedAccount && <BalanceAdjustForm key={selectedAccount.id} account={selectedAccount} mode="reconcile" onDone={close} />}
        {kind === "CARD_PAYMENT" && selectedAccount && (
          <PaymentForm
            key={selectedAccount.id}
            card={selectedAccount}
            payerAccounts={accounts.filter((a) => a.type !== "CREDIT_CARD")}
            statementBalance={statementBalances[selectedAccount.id] ?? 0}
            onDone={close}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** The plain INCOME/EXPENSE/TRANSFER form. Radix unmounts the dialog content on close, so state
 * starts fresh (from `transaction`, in edit mode) on every open. */
function TransactionForm({
  accounts,
  categories: initialCategories,
  transaction,
  onDone,
}: {
  accounts: AccountDTO[];
  categories: CategoryDTO[];
  transaction?: TransactionViewDTO;
  onDone: () => void;
}) {
  const isEdit = !!transaction;
  const router = useRouter();
  const guardNegative = useNegativeBalanceGuard();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [categories, setCategories] = useState(initialCategories);

  const [type, setType] = useState<TransactionType>((transaction?.type as TransactionType) ?? "EXPENSE");
  const [amount, setAmount] = useState(transaction ? String(transaction.amount) : "");
  const [date, setDate] = useState(transaction?.date ?? todayIso());
  const [description, setDescription] = useState(transaction?.description ?? "");
  // A new entry starts from the last account and the last EXPENSE category used (auditoria U17).
  const liquidIds = accounts.filter((a) => a.type !== "CREDIT_CARD").map((a) => a.id);
  const [originAccountId, setOriginAccountId] = useState(
    transaction ? (transaction.originAccountId ?? NONE) : (recallId("account:EXPENSE", liquidIds) ?? NONE)
  );
  const [destinationAccountId, setDestinationAccountId] = useState(transaction?.destinationAccountId ?? NONE);
  const [categoryId, setCategoryId] = useState(
    transaction ? (transaction.categoryId ?? NONE) : (recallCategory(initialCategories, "EXPENSE") ?? NONE)
  );
  const [subcategoryId, setSubcategoryId] = useState(
    transaction ? (transaction.subcategoryId ?? NONE) : (recallSubcategory(initialCategories, "EXPENSE") ?? NONE)
  );

  function changeType(next: TransactionType) {
    setType(next);
    if (isEdit) {
      setCategoryId(NONE);
      setSubcategoryId(NONE);
      return;
    }
    setCategoryId(next === "INCOME" || next === "EXPENSE" ? (recallCategory(categories, next) ?? NONE) : NONE);
    setSubcategoryId(next === "EXPENSE" ? (recallSubcategory(categories, next) ?? NONE) : NONE);
    if (next === "INCOME" && destinationAccountId === NONE) setDestinationAccountId(recallId("account:INCOME", liquidIds) ?? NONE);
  }


  const liquidAccounts = accounts.filter((a) => a.type !== "CREDIT_CARD");
  const relevantCategories = useMemo(() => categories.filter((c) => c.type === type), [categories, type]);
  const selectedCategory = relevantCategories.find((c) => c.id === categoryId);


  function handleSubmit() {
    setError(null);
    const parsed = transactionSchema.safeParse({
      type,
      amount: Number(amount),
      date,
      description: description || undefined,
      originAccountId: originAccountId === NONE ? undefined : originAccountId,
      destinationAccountId: destinationAccountId === NONE ? undefined : destinationAccountId,
      categoryId: type === "INCOME" || type === "EXPENSE" ? (categoryId === NONE ? undefined : categoryId) : undefined,
      subcategoryId: type === "EXPENSE" ? (subcategoryId === NONE ? undefined : subcategoryId) : undefined,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Dados inválidos");
      return;
    }
    startTransition(async () => {
      try {
        if (isEdit) {
          const outcome = await guardNegative((confirmNegative) => updateTransactionAction({ id: transaction.id, ...parsed.data }, { confirmNegative }));
          if (!outcome.done) return;
        } else {
          const outcome = await guardNegative((confirmNegative) => createTransactionAction(parsed.data, { confirmNegative }));
          if (!outcome.done) return;
          rememberChoices(parsed.data);
        }
        router.refresh();
        showToast("Lançamento salvo");
        onDone();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Erro ao salvar lançamento");
      }
    });
  }

  return (
    <>
        <Field>
          <Label>Tipo</Label>
          <Select value={type} onValueChange={(v) => changeType(v as TransactionType)}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="EXPENSE">Despesa</SelectItem>
              <SelectItem value="INCOME">Receita</SelectItem>
              <SelectItem value="TRANSFER">Transferência</SelectItem>
            </SelectContent>
          </Select>
          {!isEdit && <p className="mt-1 text-xs opacity-70">Pra pagar fatura de cartão, escolha &quot;Pagar Fatura&quot; no Tipo de movimentação acima.</p>}
        </Field>

        <div className="grid grid-cols-2 gap-2">
          <Field>
            <Label>Valor</Label>
            <Input type="number" step="0.01" min="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Field>
            <Label>Data</Label>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>

        {(type === "EXPENSE" || type === "TRANSFER") && (
          <Field>
            <Label>Conta de origem</Label>
            <AccountSelect accounts={liquidAccounts} value={originAccountId} onChange={setOriginAccountId} />
            <AccountBalanceHint accounts={liquidAccounts} accountId={originAccountId} />
          </Field>
        )}

        {(type === "INCOME" || type === "TRANSFER") && (
          <Field>
            <Label>Conta de destino</Label>
            <AccountSelect accounts={liquidAccounts} value={destinationAccountId} onChange={setDestinationAccountId} />
            <AccountBalanceHint accounts={liquidAccounts} accountId={destinationAccountId} />
          </Field>
        )}

        {(type === "INCOME" || type === "EXPENSE") && (
          <Field>
            <Label>Categoria</Label>
            <CategorySelect
              categories={categories}
              type={type}
              value={categoryId}
              onChange={(v) => { setCategoryId(v); setSubcategoryId(NONE); }}
              onCategoryCreated={(created) => setCategories((prev) => [...prev, created])}
              noneValue={NONE}
              noneLabel="Sem categoria"
            />
          </Field>
        )}

        {type === "EXPENSE" && selectedCategory && (
          <Field>
            <Label>Subcategoria</Label>
            <SubcategorySelect
              subcategories={selectedCategory.subcategories}
              categoryId={selectedCategory.id}
              value={subcategoryId}
              onChange={setSubcategoryId}
              onSubcategoryCreated={(created) =>
                setCategories((prev) => prev.map((c) => (c.id === selectedCategory.id ? { ...c, subcategories: [...c.subcategories, created] } : c)))
              }
              noneValue={NONE}
              noneLabel="Sem subcategoria"
            />
          </Field>
        )}

        <Field>
          <Label>Descrição</Label>
          <Textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
            placeholder={type === "TRANSFER" ? "Transferência entre contas" : undefined}
          />
        </Field>

        <FieldError>{error}</FieldError>
        <DialogActions>
          <DialogClose asChild><Button variant="secondary" size="sm">Cancelar</Button></DialogClose>
          <Button size="sm" disabled={pending || !amount} onClick={handleSubmit}>{pending ? "Salvando..." : "Salvar"}</Button>
        </DialogActions>
    </>
  );
}

const CATEGORY_KEY = (type: "INCOME" | "EXPENSE") => `category:${type}`;
const SUBCATEGORY_KEY = (type: "INCOME" | "EXPENSE") => `subcategory:${type}`;

function recallCategory(categories: CategoryDTO[], type: "INCOME" | "EXPENSE"): string | null {
  return recallId(CATEGORY_KEY(type), categories.filter((c) => c.type === type && !c.isSystem).map((c) => c.id));
}

function recallSubcategory(categories: CategoryDTO[], type: "INCOME" | "EXPENSE"): string | null {
  const categoryId = recallCategory(categories, type);
  const category = categories.find((c) => c.id === categoryId);
  return category ? recallId(SUBCATEGORY_KEY(type), category.subcategories.map((s) => s.id)) : null;
}

function rememberChoices(data: { type: string; originAccountId?: string | null; destinationAccountId?: string | null; categoryId?: string | null; subcategoryId?: string | null }) {
  if (data.type !== "INCOME" && data.type !== "EXPENSE") return;
  remember(`account:${data.type}`, data.type === "EXPENSE" ? data.originAccountId : data.destinationAccountId);
  remember(CATEGORY_KEY(data.type), data.categoryId);
  // A category without subcategory must not inherit the previous one's subcategory next time.
  if (data.subcategoryId) remember(SUBCATEGORY_KEY(data.type), data.subcategoryId);
  else forget(SUBCATEGORY_KEY(data.type));
}
