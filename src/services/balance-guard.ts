import { createClient } from "@/lib/supabase/server";
import { addMoney } from "@/lib/utils/money";
import { NegativeBalanceError, type BalanceGuardOptions, type NegativeBalanceWarning } from "@/lib/utils/negative-balance";
import { getAccountBalance } from "./accounts.service";

type SupabaseClient = Awaited<ReturnType<typeof createClient>>;

/** The only fields of a `transactions` row that move an account balance (see getAccountBalance). */
export type MovementRow = {
  origin_account_id: string | null;
  destination_account_id: string | null;
  amount: number;
};

/** accountId -> net change to its balance. */
export type BalanceDeltas = Record<string, number>;

function bump(deltas: BalanceDeltas, accountId: string | null, value: number) {
  if (!accountId || value === 0) return;
  deltas[accountId] = addMoney(deltas[accountId] ?? 0, value);
}

/**
 * Net balance change per account of removing `removed` rows and adding `added` rows — an
 * insert is `{ added }`, a delete is `{ removed }`, an edit is both (old row out, new row in).
 * Mirrors getAccountBalance: origin loses `amount`, destination gains it.
 */
export function movementDeltas({ removed = [], added = [] }: { removed?: MovementRow[]; added?: MovementRow[] }): BalanceDeltas {
  const deltas: BalanceDeltas = {};
  for (const row of removed) {
    bump(deltas, row.origin_account_id, Number(row.amount));
    bump(deltas, row.destination_account_id, -Number(row.amount));
  }
  for (const row of added) {
    bump(deltas, row.origin_account_id, -Number(row.amount));
    bump(deltas, row.destination_account_id, Number(row.amount));
  }
  return deltas;
}

export async function fetchMovementRows(supabase: SupabaseClient, ids: string[]): Promise<MovementRow[]> {
  if (!ids.length) return [];
  const { data, error } = await supabase.from("transactions").select("origin_account_id, destination_account_id, amount").in("id", ids);
  if (error) throw new Error(error.message);
  return data ?? [];
}

/**
 * Throws NegativeBalanceError when any CASH/BANK account that loses money in `deltas` would end
 * below zero (including one already negative going further down), unless the user already
 * confirmed. Must run BEFORE the first write of the operation, so a refusal leaves nothing behind
 * and the confirmed retry can safely redo the whole operation. Credit cards are never checked —
 * their "balance" is debt, guarded by the limit warning instead.
 */
export async function assertNoNegativeBalance(deltas: BalanceDeltas, options?: BalanceGuardOptions): Promise<void> {
  if (options?.confirmNegative) return;
  const losing = Object.keys(deltas).filter((id) => deltas[id] < 0);
  if (!losing.length) return;

  const supabase = await createClient();
  const { data: accounts, error } = await supabase.from("accounts").select("id, name, type").in("id", losing);
  if (error) throw new Error(error.message);

  const warnings: NegativeBalanceWarning[] = [];
  for (const account of accounts ?? []) {
    if (account.type !== "CASH" && account.type !== "BANK") continue;
    const currentBalance = await getAccountBalance(account.id);
    const projectedBalance = addMoney(currentBalance, deltas[account.id]);
    if (projectedBalance < 0) {
      warnings.push({ accountId: account.id, accountName: account.name, currentBalance, projectedBalance });
    }
  }
  if (warnings.length) throw new NegativeBalanceError(warnings);
}

/** Shorthand: guard a set of `transactions` rows being removed/added. */
export async function assertMovementKeepsBalance(
  change: { removed?: MovementRow[]; added?: MovementRow[] },
  options?: BalanceGuardOptions
): Promise<void> {
  await assertNoNegativeBalance(movementDeltas(change), options);
}
