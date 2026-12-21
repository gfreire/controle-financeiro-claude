"use client";

import { useRouter } from "next/navigation";
import { ConfirmDeleteDialog } from "@/components/ui/confirm-delete-dialog";
import { deleteCardPurchaseAction } from "../actions";
import { Trash2 } from "lucide-react";

/** `trigger` replaces the default icon button (e.g. a menu item — see PurchaseActions). */
export function DeletePurchaseButton({
  purchaseId,
  description,
  trigger,
}: {
  purchaseId: string;
  description: string;
  trigger?: React.ReactNode;
}) {
  const router = useRouter();

  return (
    <ConfirmDeleteDialog
      trigger={
        trigger ?? (
          <button className="p-1.5 -m-1.5 text-text/70 hover:text-danger-600" aria-label="Excluir compra">
            <Trash2 className="size-3.5" strokeWidth={1.5} />
          </button>
        )
      }
      title={`Excluir "${description || "compra"}"?`}
      description="Todas as parcelas dessa compra serão excluídas junto."
      onConfirm={async () => {
        await deleteCardPurchaseAction(purchaseId);
        router.refresh();
      }}
    />
  );
}
