"use client";

import { useRouter } from "next/navigation";
import { ConfirmDeleteDialog } from "@/components/ui/confirm-delete-dialog";
import { deleteReservoirTransactionAction } from "../actions";
import { Trash2 } from "lucide-react";
import { useNegativeBalanceGuard } from "@/components/providers/negative-balance-confirm";

export function DeleteReservoirTransactionButton({
  entryId,
  description,
  isWithdrawal,
}: {
  entryId: string;
  description: string;
  isWithdrawal: boolean;
}) {
  const router = useRouter();
  const guardNegative = useNegativeBalanceGuard();

  return (
    <ConfirmDeleteDialog
      trigger={
        <button type="button" className="p-1.5 -m-1.5 opacity-60 hover:opacity-100 hover:text-danger-600" aria-label="Excluir lançamento">
          <Trash2 className="size-3" strokeWidth={1.5} />
        </button>
      }
      title={`Excluir "${description || "lançamento"}"?`}
      description={isWithdrawal ? "Isso também exclui o lançamento vinculado na conta de destino." : undefined}
      onConfirm={async () => {
        const outcome = await guardNegative((confirmNegative) => deleteReservoirTransactionAction(entryId, { confirmNegative }));
        if (!outcome.done) return false;
        router.refresh();
      }}
    />
  );
}
