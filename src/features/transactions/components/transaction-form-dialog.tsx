"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Dialog, DialogContent, DialogTitle, DialogActions, DialogTrigger, DialogClose } from "@/components/ui/dialog";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Field, Label, Input, Textarea, FieldError } from "@/components/ui/input";
import { CategorySelect, SubcategorySelect } from "@/features/categories/components/category-select";
import { AccountSelect, AccountBalanceHint } from "@/components/ui/account-select";
import { Plus, Pencil } from "lucide-react";
import { BalanceAdjustForm } from "@/features/accounts/components/balance-adjust-dialog";
import { InterestForm } from "@/features/accounts/components/interest-dialog";
import { CardCreditForm } from "@/features/cards/components/card-credit-dialog";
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

type PlainType = Extract<TransactionType, "EXPENSE" | "INCOME" | "TRANSFER">;
type MovementKind = PlainType | "CARD_PURCHASE" | "CARD_PAYMENT" | "CARD_CREDIT" | "INTEREST" | "YIELD" | "RECONCILE";

const PLAIN_LABEL: Record<PlainType, string> = {
  EXPENSE: "Despesa",
  INCOME: "Receita",
  TRANSFER: "Transferência entre contas",
};
const PLAIN_TYPES = Object.keys(PLAIN_LABEL) as PlainType[];

/** The single "Tipo de transação" picker (audit U4), grouped by where the money moves. */
const KIND_GROUPS: { label: string; kinds: { kind: MovementKind; label: string }[] }[] = [
  { label: "Movimentações bancárias", kinds: PLAIN_TYPES.map((kind) => ({ kind, label: PLAIN_LABEL[kind] })) },
  {
    label: "Cartão de crédito",
    kinds: [
      { kind: "CARD_PURCHASE", label: "Compra no cartão" },
      { kind: "CARD_PAYMENT", label: "Pagar fatura" },
      { kind: "CARD_CREDIT", label: "Lançar crédito no cartão" },
    ],
  },
  {
    label: "Juros e ajustes",
    kinds: [
      { kind: "INTEREST", label: "Lançar juros" },
      { kind: "YIELD", label: "Informar rendimento" },
      { kind: "RECONCILE", label: "Ajustar saldo" },
    ],
  },
];

const CARD_KINDS: MovementKind[] = ["CARD_PURCHASE", "CARD_PAYMENT", "CARD_CREDIT"];

function isPlainType(kind: MovementKind): kind is PlainType {
  return (PLAIN_TYPES as MovementKind[]).includes(kind);
}

/** Accounts each shortcut accepts — the same rules as the account card's and the invoice's menus.
 * Interest takes a bank account or a card: registerInterest branches on the account's type. */
function eligibleAccounts(kind: MovementKind, accounts: AccountDTO[]): AccountDTO[] {
  if (CARD_KINDS.includes(kind)) return accounts.filter((a) => a.type === "CREDIT_CARD");
  if (kind === "RECONCILE") return accounts.filter((a) => a.type === "CASH" || a.type === "BANK");
  if (kind === "INTEREST") return [...accounts.filter((a) => a.type === "BANK"), ...accounts.filter((a) => a.type === "CREDIT_CARD")];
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
  const [kind, setKind] = useState<MovementKind>("EXPENSE");
  const [accountId, setAccountId] = useState("");
  const close = () => setOpen(false);

  const kindAccounts = eligibleAccounts(kind, accounts);
  const selectedAccount = kindAccounts.find((a) => a.id === accountId);

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (next) setKind("EXPENSE");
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
          <Button size="sm" aria-label="Nova transação">
            <Plus className="size-3.5" strokeWidth={1.5} /> <span className="sm:hidden">Nova</span><span className="hidden sm:inline">Nova transação</span>
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>{isCardPaymentEdit ? "Editar pagamento de fatura" : isEdit ? "Editar transação" : "Nova transação"}</DialogTitle>

        {!isEdit && (
          <Field>
            <Label>Tipo de transação</Label>
            <Select value={kind} onValueChange={(v) => handleKindChange(v as MovementKind)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              {/* Taller than the default list: all nine options visible without scrolling. */}
              <SelectContent className="max-h-[min(26rem,var(--radix-select-content-available-height))]">
                {KIND_GROUPS.map((group) => {
                  const kinds = group.kinds.filter((k) => isPlainType(k.kind) || eligibleAccounts(k.kind, accounts).length > 0);
                  if (kinds.length === 0) return null;
                  return (
                    <SelectGroup key={group.label}>
                      <SelectLabel>{group.label}</SelectLabel>
                      {kinds.map((k) => <SelectItem key={k.kind} value={k.kind}>{k.label}</SelectItem>)}
                    </SelectGroup>
                  );
                })}
              </SelectContent>
            </Select>
          </Field>
        )}

        {!isPlainType(kind) && kind !== "CARD_PURCHASE" && (
          <Field>
            <Label>{CARD_KINDS.includes(kind) ? "Cartão" : kind === "INTEREST" ? "Conta ou cartão" : "Conta"}</Label>
            <AccountSelect accounts={kindAccounts} value={accountId} onChange={setAccountId} />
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
        {isPlainType(kind) && !isCardPaymentEdit && (
          <TransactionForm accounts={accounts} categories={initialCategories} transaction={transaction} createType={kind} onDone={close} />
        )}
        {kind === "CARD_PURCHASE" && (
          <PurchaseForm cards={kindAccounts} cardTotals={cardTotals} categories={initialCategories} onDone={close} />
        )}
        {/* key remounts the form on an account switch, so its state follows the newly picked account. */}
        {kind === "YIELD" && selectedAccount && <BalanceAdjustForm key={selectedAccount.id} account={selectedAccount} mode="yield" onDone={close} />}
        {kind === "INTEREST" && selectedAccount && <InterestForm key={selectedAccount.id} account={selectedAccount} onDone={close} />}
        {kind === "RECONCILE" && selectedAccount && <BalanceAdjustForm key={selectedAccount.id} account={selectedAccount} mode="reconcile" onDone={close} />}
        {kind === "CARD_CREDIT" && selectedAccount && <CardCreditForm key={selectedAccount.id} card={selectedAccount} onDone={close} />}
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
  createType,
  onDone,
}: {
  accounts: AccountDTO[];
  categories: CategoryDTO[];
  transaction?: TransactionViewDTO;
  /** Create mode: the type chosen in the dialog's picker. Ignored when editing (own "Tipo" field). */
  createType: PlainType;
  onDone: () => void;
}) {
  const isEdit = !!transaction;
  const router = useRouter();
  const guardNegative = useNegativeBalanceGuard();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [categories, setCategories] = useState(initialCategories);

  const [type, setType] = useState<TransactionType>((transaction?.type as TransactionType) ?? createType);
  const [amount, setAmount] = useState(transaction ? String(transaction.amount) : "");
  const [date, setDate] = useState(transaction?.date ?? todayIso());
  const [description, setDescription] = useState(transaction?.description ?? "");
  // A new entry starts from the last account and the last EXPENSE category used (auditoria U17).
  const liquidIds = accounts.filter((a) => a.type !== "CREDIT_CARD").map((a) => a.id);
  const [originAccountId, setOriginAccountId] = useState(
    transaction ? (transaction.originAccountId ?? NONE) : (recallId("account:EXPENSE", liquidIds) ?? NONE)
  );
  const [destinationAccountId, setDestinationAccountId] = useState(
    transaction ? (transaction.destinationAccountId ?? NONE) : createType === "INCOME" ? (recallId("account:INCOME", liquidIds) ?? NONE) : NONE
  );
  const [categoryId, setCategoryId] = useState(
    transaction ? (transaction.categoryId ?? NONE) : createType === "TRANSFER" ? NONE : (recallCategory(initialCategories, createType) ?? NONE)
  );
  const [subcategoryId, setSubcategoryId] = useState(
    transaction ? (transaction.subcategoryId ?? NONE) : createType === "EXPENSE" ? (recallSubcategory(initialCategories, "EXPENSE") ?? NONE) : NONE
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

  // Follow the dialog's picker without remounting, so what was already typed (value, date) stays.
  if (!isEdit && createType !== type) changeType(createType);

  const liquidAccounts = accounts.filter((a) => a.type !== "CREDIT_CARD");
  const relevantCategories = useMemo(() => categories.filter((c) => c.type === type), [categories, type]);
  const selectedCategory = relevantCategories.find((c) => c.id === categoryId);


  function handleSubmit() {
    setError(null);
    // Only the fields this type shows are sent: a hidden one may still hold a pre-filled or earlier pick.
    const usesOrigin = type !== "INCOME";
    const usesDestination = type !== "EXPENSE";
    const parsed = transactionSchema.safeParse({
      type,
      amount: Number(amount),
      date,
      description: description || undefined,
      originAccountId: usesOrigin && originAccountId !== NONE ? originAccountId : undefined,
      destinationAccountId: usesDestination && destinationAccountId !== NONE ? destinationAccountId : undefined,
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
        {isEdit && (
          <Field>
            <Label>Tipo</Label>
            <Select value={type} onValueChange={(v) => changeType(v as TransactionType)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {PLAIN_TYPES.map((t) => <SelectItem key={t} value={t}>{PLAIN_LABEL[t]}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
        )}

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
