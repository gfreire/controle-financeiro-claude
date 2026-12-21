"use client";

import { useRouter } from "next/navigation";
import { ConfirmDeleteDialog } from "@/components/ui/confirm-delete-dialog";
import { deleteDebtTransactionAction } from "../actions";
import { Trash2 } from "lucide-react";
import { useNegativeBalanceGuard } from "@/components/providers/negative-balance-confirm";

export function DeleteDebtTransactionButton({
  entryId,
  description,
  isLinked,
}: {
  entryId: string;
  description: string;
  isLinked: boolean;
}) {
  const router = useRouter();
  const guardNegative = useNegativeBalanceGuard();

  return (
    <ConfirmDeleteDialog
      trigger={
        <button type="button" className="p-1.5 -m-1.5 opacity-70 hover:opacity-100 hover:text-danger-600" aria-label="Excluir lançamento">
          <Trash2 className="size-3" strokeWidth={1.5} />
        </button>
      }
      title={`Excluir "${description || "lançamento"}"?`}
      description={isLinked ? "Isso também exclui o lançamento vinculado na conta." : undefined}
      onConfirm={async () => {
        const outcome = await guardNegative((confirmNegative) => deleteDebtTransactionAction(entryId, { confirmNegative }));
        if (!outcome.done) return false;
        router.refresh();
      }}
    />
  );
}
