"use client";

import { useRouter } from "next/navigation";
import { ConfirmDeleteDialog } from "@/components/ui/confirm-delete-dialog";
import { deactivateBudgetAction } from "../actions";
import { formatMonthLabel } from "@/lib/utils/date";
import { Trash2 } from "lucide-react";

/** Removes the budget from `month` (the month open on screen) on — earlier months keep it. */
export function DeactivateBudgetButton({ budgetId, label, month }: { budgetId: string; label: string; month: string }) {
  const router = useRouter();

  return (
    <ConfirmDeleteDialog
      trigger={
        <button className="p-1.5 -m-1.5 text-text/40 hover:text-danger-600" aria-label="Excluir orçamento">
          <Trash2 className="size-3.5" strokeWidth={1.5} />
        </button>
      }
      title={`Excluir orçamento de "${label}"?`}
      description={`Sai de ${formatMonthLabel(month)} em diante. Os meses anteriores continuam com este orçamento.`}
      onConfirm={async () => {
        await deactivateBudgetAction(budgetId, month);
        router.refresh();
      }}
    />
  );
}
