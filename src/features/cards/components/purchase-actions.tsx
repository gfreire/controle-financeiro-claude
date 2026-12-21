"use client";

import { CalendarRange, FastForward, MoreVertical, Pencil, Trash2, Undo2 } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { PurchaseFormDialog } from "./purchase-form-dialog";
import { AdvanceInstallmentsDialog } from "./advance-installments-dialog";
import { InstallmentScheduleDialog } from "./installment-schedule-dialog";
import { RefundPurchaseDialog } from "./refund-purchase-dialog";
import { DeletePurchaseButton } from "./delete-purchase-button";
import type { AccountDTO, CardPurchaseDTO, CategoryDTO } from "@/types/dto";

type Props = {
  purchase: CardPurchaseDTO;
  cards: AccountDTO[];
  cardTotals: Record<string, number>;
  categories: CategoryDTO[];
  /**
   * "icons" (desktop): one small icon per action, in a row.
   * "menu" (phones): a single 44px "⋮" button opening the actions by name — five icons didn't fit
   * beside the amount and their touch areas overlapped (mobile audit, B5).
   */
  variant: "icons" | "menu";
};

/** Every action on a card purchase's invoice row: edit, antecipar, vigência, estornar, excluir. */
export function PurchaseActions({ purchase, cards, cardTotals, categories, variant }: Props) {
  const canAdvance = !purchase.refundedAt && purchase.remainingUnbilledAmount > 0;
  const canEditSchedule = !purchase.refundedAt && purchase.installmentsCount > 1;
  const canRefund = !purchase.refundedAt;

  if (variant === "icons") {
    return (
      <>
        <PurchaseFormDialog
          cards={cards}
          cardTotals={cardTotals}
          categories={categories}
          purchase={purchase}
          trigger={
            <button className="p-1.5 -m-1.5 text-text/70 hover:text-accent" aria-label="Editar compra">
              <Pencil className="size-3.5" strokeWidth={1.5} />
            </button>
          }
        />
        {canAdvance && <AdvanceInstallmentsDialog purchase={purchase} />}
        {canEditSchedule && <InstallmentScheduleDialog purchase={purchase} />}
        {canRefund && <RefundPurchaseDialog purchase={purchase} />}
        <DeletePurchaseButton purchaseId={purchase.id} description={purchase.description} />
      </>
    );
  }

  // Same nesting as the "Fatura ▾" menu (InvoiceMenu): each item is its dialog's trigger, and
  // preventDefault keeps the menu mounted so the dialog living inside it stays open.
  function menuItem(icon: React.ReactNode, label: string, danger = false) {
    return (
      <DropdownMenuItem onSelect={(e) => e.preventDefault()} className={`flex items-center gap-2.5 py-3 ${danger ? "text-danger-600" : ""}`}>
        {icon}
        {label}
      </DropdownMenuItem>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="-my-2.5 -mr-2 flex size-11 shrink-0 items-center justify-center text-text/65 hover:text-accent"
          aria-label={`Ações da compra ${purchase.description || ""}`.trim()}
        >
          <MoreVertical className="size-4" strokeWidth={1.5} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <PurchaseFormDialog
          cards={cards}
          cardTotals={cardTotals}
          categories={categories}
          purchase={purchase}
          trigger={menuItem(<Pencil className="size-4" strokeWidth={1.5} />, "Editar compra")}
        />
        {canAdvance && (
          <AdvanceInstallmentsDialog purchase={purchase} trigger={menuItem(<FastForward className="size-4" strokeWidth={1.5} />, "Antecipar parcelas")} />
        )}
        {canEditSchedule && (
          <InstallmentScheduleDialog purchase={purchase} trigger={menuItem(<CalendarRange className="size-4" strokeWidth={1.5} />, "Vigência das parcelas")} />
        )}
        {canRefund && (
          <RefundPurchaseDialog purchase={purchase} trigger={menuItem(<Undo2 className="size-4" strokeWidth={1.5} />, "Estornar compra")} />
        )}
        <DeletePurchaseButton
          purchaseId={purchase.id}
          description={purchase.description}
          trigger={menuItem(<Trash2 className="size-4" strokeWidth={1.5} />, "Excluir compra", true)}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
