"use client";

import { createContext, useCallback, useContext, useState } from "react";
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogActions } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/utils/currency";
import { isNegativeBalanceResult, type NegativeBalanceResult, type NegativeBalanceWarning } from "@/lib/utils/negative-balance";

/**
 * "Conta negativa precisa de confirmação" (pedido do usuário, 2026-12-20) — the client half of
 * `lib/utils/negative-balance.ts`. One dialog for the whole app, mounted in the (app) layout;
 * every form that saves something able to push a cash/bank account below zero runs its Server
 * Action through `useNegativeBalanceGuard()`. The first call goes without confirmation; if the
 * server answers with the accounts that would go negative, this dialog asks, and only a "Salvar
 * mesmo assim" re-sends the same call with `confirmNegative: true`. Opens on top of the form's
 * own dialog (Radix stacks dialogs), so "Voltar e corrigir" drops the user back on the form with
 * everything they typed.
 */

type Ask = (warnings: NegativeBalanceWarning[]) => Promise<boolean>;

const NegativeBalanceConfirmContext = createContext<Ask | null>(null);

export function NegativeBalanceConfirmProvider({ children }: { children: React.ReactNode }) {
  const [pending, setPending] = useState<{ warnings: NegativeBalanceWarning[]; resolve: (ok: boolean) => void } | null>(null);

  const ask = useCallback<Ask>((warnings) => new Promise<boolean>((resolve) => setPending({ warnings, resolve })), []);

  function answer(ok: boolean) {
    pending?.resolve(ok);
    setPending(null);
  }

  const single = pending?.warnings.length === 1;

  return (
    <NegativeBalanceConfirmContext.Provider value={ask}>
      {children}
      <Dialog open={!!pending} onOpenChange={(open) => { if (!open) answer(false); }}>
        <DialogContent>
          <DialogTitle>{single ? "A conta vai ficar negativa" : "Contas vão ficar negativas"}</DialogTitle>
          <DialogDescription>
            Confira se a conta e o valor estão certos antes de salvar.
          </DialogDescription>
          <ul className="flex flex-col gap-1.5 text-sm">
            {pending?.warnings.map((w) => (
              <li key={w.accountId} className="border border-divider px-3 py-2">
                <p className="font-medium">{w.accountName}</p>
                <p className="text-xs">
                  <span className="opacity-70">Saldo agora </span>
                  <span className="tabular-nums">{formatCurrency(w.currentBalance)}</span>
                  <span className="opacity-70"> → fica </span>
                  <span className="font-medium tabular-nums text-danger-600">{formatCurrency(w.projectedBalance)}</span>
                </p>
              </li>
            ))}
          </ul>
          <DialogActions>
            <Button variant="secondary" size="sm" onClick={() => answer(false)}>Voltar e corrigir</Button>
            <Button variant="danger" size="sm" onClick={() => answer(true)}>Salvar mesmo assim</Button>
          </DialogActions>
        </DialogContent>
      </Dialog>
    </NegativeBalanceConfirmContext.Provider>
  );
}

export type GuardedOutcome<T> = { done: true; value: T } | { done: false };

/**
 * Wraps a guarded Server Action call: `call(false)` first; if it comes back as a
 * NegativeBalanceResult, asks the user, and on "Salvar mesmo assim" runs `call(true)`.
 * `{ done: false }` means the user chose to go back — nothing was saved, keep the form open.
 */
export function useNegativeBalanceGuard() {
  const ask = useContext(NegativeBalanceConfirmContext);
  return useCallback(
    async <T,>(call: (confirmNegative: boolean) => Promise<T | NegativeBalanceResult>): Promise<GuardedOutcome<T>> => {
      const first = await call(false);
      if (!isNegativeBalanceResult(first)) return { done: true, value: first };
      const ok = ask
        ? await ask(first.negativeBalance)
        : window.confirm(
            first.negativeBalance.map((w) => `${w.accountName} vai ficar com ${formatCurrency(w.projectedBalance)}.`).join("\n") + "\nSalvar mesmo assim?"
          );
      if (!ok) return { done: false };
      const second = await call(true);
      if (isNegativeBalanceResult(second)) return { done: false };
      return { done: true, value: second };
    },
    [ask]
  );
}
