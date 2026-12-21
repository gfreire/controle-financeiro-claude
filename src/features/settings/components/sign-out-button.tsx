"use client";

import { useState, useTransition } from "react";
import { LogOut } from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogActions, DialogTrigger, DialogClose } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { signOut } from "@/app/(auth)/actions";

/**
 * "Sair" lives here, behind a confirmation (auditoria mobile U11) — in the header one stray tap
 * logged you out, and logging back in on the installed app is a chore.
 */
export function SignOutButton() {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="danger" size="sm" className="self-start">
          <LogOut className="size-3.5" strokeWidth={1.5} /> Sair da conta
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle>Sair da conta?</DialogTitle>
        <DialogDescription>Você vai precisar entrar de novo com e-mail e senha neste aparelho.</DialogDescription>
        <DialogActions>
          <DialogClose asChild><Button variant="secondary" size="sm">Cancelar</Button></DialogClose>
          <Button variant="danger" size="sm" disabled={pending} onClick={() => startTransition(() => signOut())}>
            {pending ? "Saindo..." : "Sair"}
          </Button>
        </DialogActions>
      </DialogContent>
    </Dialog>
  );
}
