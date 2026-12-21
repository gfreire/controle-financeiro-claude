"use client";

import { useState, useTransition } from "react";
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogActions, DialogTrigger, DialogClose } from "./dialog";
import { Button } from "./button";
import { FieldError } from "./input";
import { showToast } from "@/components/providers/toast";

export function ConfirmDeleteDialog({
  trigger,
  title,
  description,
  onConfirm,
}: {
  trigger: React.ReactNode;
  title: string;
  description?: string;
  /** Resolve `false` to keep the dialog open without an error (e.g. the user backed out of a
   * follow-up confirmation, so nothing was deleted). */
  onConfirm: () => Promise<void | false>;
}) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function handleConfirm() {
    setError(null);
    startTransition(async () => {
      try {
        const result = await onConfirm();
        if (result !== false) {
          setOpen(false);
          showToast("Excluído");
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Erro ao excluir");
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent>
        <DialogTitle>{title}</DialogTitle>
        {description && <DialogDescription>{description}</DialogDescription>}
        <FieldError>{error}</FieldError>
        <DialogActions>
          <DialogClose asChild><Button variant="secondary" size="sm">Cancelar</Button></DialogClose>
          <Button variant="danger" size="sm" disabled={pending} onClick={handleConfirm}>
            {pending ? "Excluindo..." : "Excluir"}
          </Button>
        </DialogActions>
      </DialogContent>
    </Dialog>
  );
}
