/**
 * "Conta negativa precisa de confirmação" (pedido do usuário, 2026-12-20). Saldo negativo em
 * conta em dinheiro/banco continua permitido, mas nunca em silêncio: toda operação que deixaria
 * uma conta CASH/BANK abaixo de zero é recusada uma primeira vez com a lista de contas afetadas,
 * e só grava quando o cliente reenvia com `confirmNegative: true` (o usuário confirmou que não
 * foi erro de digitação/conta errada). Este arquivo é puro (usado no servidor e no cliente);
 * o cálculo fica em `services/balance-guard.ts` e o diálogo em
 * `components/providers/negative-balance-confirm.tsx`.
 */

export type NegativeBalanceWarning = {
  accountId: string;
  accountName: string;
  currentBalance: number;
  projectedBalance: number;
};

/** What a guarded Server Action returns instead of saving, when confirmation is needed. */
export type NegativeBalanceResult = { negativeBalance: NegativeBalanceWarning[] };

/** Optional last argument of every guarded service function / Server Action. */
export type BalanceGuardOptions = { confirmNegative?: boolean };

export class NegativeBalanceError extends Error {
  readonly warnings: NegativeBalanceWarning[];
  constructor(warnings: NegativeBalanceWarning[]) {
    super("A operação deixaria uma conta com saldo negativo.");
    this.name = "NegativeBalanceError";
    this.warnings = warnings;
  }
}

export function isNegativeBalanceResult(value: unknown): value is NegativeBalanceResult {
  return typeof value === "object" && value !== null && Array.isArray((value as NegativeBalanceResult).negativeBalance);
}

/**
 * Runs a service call inside a Server Action, turning a NegativeBalanceError into a plain
 * serializable result (Server Action errors lose their message in production builds, and this
 * one carries data the client needs to show the confirmation).
 */
export async function withNegativeBalanceGuard<T>(fn: () => Promise<T>): Promise<T | NegativeBalanceResult> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof NegativeBalanceError) return { negativeBalance: e.warnings };
    throw e;
  }
}
