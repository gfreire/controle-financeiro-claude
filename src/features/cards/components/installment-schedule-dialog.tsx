"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogActions, DialogTrigger, DialogClose } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, FieldError } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { PaidInvoiceMark } from "@/components/ui/invoice-paid-badge";
import { getPurchaseInstallmentScheduleAction, updatePurchaseInstallmentCompetencesAction } from "../actions";
import { formatCurrency } from "@/lib/utils/currency";
import { addMonthsToIsoDate, formatMonthLabel, monthsBetween } from "@/lib/utils/date";
import { CalendarRange, Clock } from "lucide-react";
import type { CardPurchaseDTO, PurchaseInstallmentScheduleDTO } from "@/types/dto";
import { showToast } from "@/components/providers/toast";

function shiftMonth(month: string, delta: number): string {
  return addMonthsToIsoDate(`${month}-01`, delta).slice(0, 7);
}

/**
 * "Vigência das parcelas" (AI_CONTEXT.md) — edit the invoice month of each installment of a
 * purchase, to mirror what the issuer really did (e.g. a purchase on the closing day that the bank
 * pushed a month, never billing two installments of the same purchase in one invoice). Only moves
 * competence; never creates a payment. "Mover as seguintes junto" (default on) shifts every later
 * installment by the same number of months — the common case.
 *
 * Markers per row: "paga antes do sistema" and "Paga" (its invoice is fully paid, same green mark
 * as /cards) are locked and never shifted; "fatura atual" (the open invoice, follows the month
 * picked) stays editable. No installment may move into a paid invoice.
 */
/** Paid before the system, or in an invoice that's already fully paid — never moves. */
function isLocked(installment: PurchaseInstallmentScheduleDTO | undefined): boolean {
  return !!installment && (installment.paidBeforeSystem || installment.invoicePaid);
}

/** `trigger` replaces the default icon button (e.g. a menu item — see PurchaseActions). */
export function InstallmentScheduleDialog({ purchase, trigger }: { purchase: CardPurchaseDTO; trigger?: React.ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [original, setOriginal] = useState<PurchaseInstallmentScheduleDTO[]>([]);
  const [months, setMonths] = useState<string[]>([]);
  const [openInvoiceMonth, setOpenInvoiceMonth] = useState<string | null>(null);
  const [paidInvoiceMonths, setPaidInvoiceMonths] = useState<Set<string>>(new Set());
  const [shiftFollowing, setShiftFollowing] = useState(true);

  async function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) return;
    setError(null);
    setLoading(true);
    try {
      const schedule = await getPurchaseInstallmentScheduleAction(purchase.id);
      setOriginal(schedule.installments);
      setMonths(schedule.installments.map((s) => s.competenceMonth));
      setOpenInvoiceMonth(schedule.openInvoiceMonth);
      setPaidInvoiceMonths(new Set(schedule.paidInvoiceMonths));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao carregar parcelas");
    } finally {
      setLoading(false);
    }
  }

  function handleMonthChange(index: number, value: string) {
    if (!value) return;
    setMonths((prev) => {
      const delta = monthsBetween(prev[index], value);
      return prev.map((m, j) => {
        if (j === index) return value;
        if (shiftFollowing && j > index && !isLocked(original[j])) return shiftMonth(m, delta);
        return m;
      });
    });
  }

  const orderError = months.findIndex((m, i) => i > 0 && m < months[i - 1]);
  const intoPaidIndex = months.findIndex((m, i) => m !== original[i]?.competenceMonth && paidInvoiceMonths.has(m));
  const intoPaidError =
    intoPaidIndex >= 0 ? `A fatura de ${formatMonthLabel(months[intoPaidIndex])} já está paga — a parcela ${intoPaidIndex + 1} não pode entrar nela.` : null;
  const orderMessage = orderError > 0 ? `A parcela ${orderError + 1} não pode faturar antes da parcela ${orderError}.` : null;
  const changed = months.some((m, i) => m !== original[i]?.competenceMonth);

  function handleSave() {
    setError(null);
    if (orderMessage || intoPaidError) {
      setError(orderMessage ?? intoPaidError);
      return;
    }
    startTransition(async () => {
      try {
        await updatePurchaseInstallmentCompetencesAction({
          purchaseId: purchase.id,
          items: original.map((s, i) => ({ id: s.id, competenceMonth: months[i] })),
        });
        router.refresh();
        showToast("Parcelas atualizadas");
        setOpen(false);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Erro ao salvar a vigência");
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        {trigger ?? (
          <button className="p-1.5 -m-1.5 text-text/70 hover:text-accent" aria-label="Vigência das parcelas">
            <CalendarRange className="size-3.5" strokeWidth={1.5} />
          </button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Vigência das parcelas</DialogTitle>
        <DialogDescription>
          Ajuste em qual fatura cada parcela de &quot;{purchase.description || "compra"}&quot; cai, pra ficar igual à fatura real do banco. Só muda o mês da fatura — valores e pagamentos não mudam.
        </DialogDescription>

        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={shiftFollowing} onCheckedChange={(v) => setShiftFollowing(v === true)} />
          Mover as parcelas seguintes junto
        </label>

        {loading ? (
          <p className="text-sm opacity-70">Carregando parcelas…</p>
        ) : (
          <div className="max-h-[50vh] divide-y divide-divider overflow-y-auto border border-divider">
            {original.map((s, i) => {
              const sameAsPrevious = i > 0 && months[i] === months[i - 1];
              const isChanged = months[i] !== s.competenceMonth;
              const isOpenInvoice = months[i] === openInvoiceMonth;
              return (
                <div key={s.id} className="flex items-center gap-3 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                      Parcela {s.number}/{original.length}
                      {s.paidBeforeSystem && <Badge variant="accent">paga antes do sistema</Badge>}
                      {!s.paidBeforeSystem && s.invoicePaid && <PaidInvoiceMark />}
                      {isOpenInvoice && (
                        <Badge variant="warning">
                          <Clock className="size-3" strokeWidth={2} /> Fatura atual
                        </Badge>
                      )}
                    </p>
                    <p className="text-xs tabular-nums opacity-70">
                      {formatCurrency(s.amount)}
                      {sameAsPrevious && " · mesma fatura da anterior"}
                      {isChanged && " · alterada"}
                    </p>
                  </div>
                  <Input
                    type="month"
                    className={isChanged ? "w-40 border-accent" : "w-40"}
                    value={months[i] ?? ""}
                    disabled={isLocked(s) || pending}
                    aria-invalid={orderError === i || intoPaidIndex === i}
                    onChange={(e) => handleMonthChange(i, e.target.value)}
                  />
                </div>
              );
            })}
          </div>
        )}

        <FieldError>{error ?? orderMessage ?? intoPaidError}</FieldError>
        <DialogActions>
          <DialogClose asChild><Button variant="secondary" size="sm">Cancelar</Button></DialogClose>
          <Button size="sm" disabled={pending || loading || !changed || !!orderMessage || !!intoPaidError} onClick={handleSave}>
            {pending ? "Salvando..." : "Salvar"}
          </Button>
        </DialogActions>
      </DialogContent>
    </Dialog>
  );
}
