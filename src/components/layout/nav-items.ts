import type { LucideIcon } from "lucide-react";
import { LayoutDashboard, ArrowLeftRight, Wallet, CreditCard, Vault, HandCoins, FileWarning, CalendarClock, PiggyBank, Target, Settings, ChartColumn } from "lucide-react";

/** `id` is stable and is what `profiles.preferences.navOrder` stores — never rename one. */
export type NavItem = { id: NavId; href: string; label: string; icon: LucideIcon };

export const NAV_IDS = [
  "dashboard", "transactions", "accounts", "cards", "reservoirs", "goals", "debts", "overdue-bills",
  "installment-plans", "budgets", "reports", "settings",
] as const;
export type NavId = (typeof NAV_IDS)[number];

/** Default order: these four in the mobile bottom bar, the rest under "Mais". */
export const PRIMARY_NAV: NavItem[] = [
  { id: "dashboard", href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "transactions", href: "/transactions", label: "Movimentações", icon: ArrowLeftRight },
  { id: "accounts", href: "/accounts", label: "Contas", icon: Wallet },
  { id: "cards", href: "/cards", label: "Cartões", icon: CreditCard },
];

// "Receita Programada" is the display name for the `reservoirs` feature (route/table/DTO names
// unchanged by design, see AI_CONTEXT.md "Reservoir"). Renamed 2026-08-07: "Reservatórios" with a
// water-droplet icon didn't read as what the feature actually is — expected/pending income you
// track before it's real money. `Vault` (cofre) matches the feature's own internal nickname
// ("Cofre" in AI_CONTEXT.md) without duplicating PiggyBank (Orçamentos) or HandCoins (Dívidas).
// "Dívidas" was one screen holding all three `debts.kind` values. Split into three dedicated
// screens 2026-08-29 (at the user's request — "só separar forms e menus para ser mais intuitivo"):
// PERSONAL stays on /debts (renamed "Dívidas Pessoais"), OVERDUE_BILL → /overdue-bills, and
// INSTALLMENT_PLAN → /installment-plans. Every domain rule is unchanged — this is presentation
// only (see AI_CONTEXT.md "Dívidas — subtipos" → "Telas separadas").
export const SECONDARY_NAV: NavItem[] = [
  { id: "reservoirs", href: "/reservoirs", label: "Receita Programada", icon: Vault },
  { id: "goals", href: "/goals", label: "Metas", icon: Target },
  { id: "debts", href: "/debts", label: "Dívidas Pessoais", icon: HandCoins },
  { id: "overdue-bills", href: "/overdue-bills", label: "Contas em Atraso", icon: FileWarning },
  { id: "installment-plans", href: "/installment-plans", label: "Parcelamento Programado", icon: CalendarClock },
  { id: "budgets", href: "/budgets", label: "Orçamentos", icon: PiggyBank },
  { id: "reports", href: "/reports", label: "Relatórios", icon: ChartColumn },
  { id: "settings", href: "/settings", label: "Configurações", icon: Settings },
];

export const ALL_NAV: NavItem[] = [...PRIMARY_NAV, ...SECONDARY_NAV];

/** How many screens the mobile bottom bar shows before "Mais". */
export const BOTTOM_BAR_SIZE = 4;

/** Configurações is never reorderable: always last (in "Mais" on phones), so nobody locks it away. */
export const SETTINGS_NAV_ID: NavId = "settings";

/**
 * The user's menu order (`profiles.preferences.navOrder`) applied to the known screens: saved ids
 * first, in their order (unknown/removed ids dropped), then any screen the list doesn't mention yet
 * — a menu added after the user saved — in its default position, then Configurações. Pure, so
 * the server layout and the Settings editor resolve the same list.
 */
export function resolveNavOrder(saved: readonly string[] | undefined): NavItem[] {
  const byId = new Map(ALL_NAV.map((item) => [item.id, item]));
  const ordered: NavItem[] = [];
  const seen = new Set<string>([SETTINGS_NAV_ID]);
  for (const id of saved ?? []) {
    const item = byId.get(id as NavId);
    if (item && !seen.has(id)) {
      ordered.push(item);
      seen.add(id);
    }
  }
  for (const item of ALL_NAV) if (!seen.has(item.id)) ordered.push(item);
  ordered.push(byId.get(SETTINGS_NAV_ID)!);
  return ordered;
}
