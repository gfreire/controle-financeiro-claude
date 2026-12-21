import type { AccountDTO, CategoryDTO } from "@/types/dto";

/**
 * Option groups and selection helpers for the multi-select filters (`CategoryCheckboxFilter`):
 * the dashboard, Movimentações, Cartões and the report form all offer the same "check to add"
 * pickers for categories, subcategories and accounts/cards.
 */
export type FilterOption = { id: string; name: string; icon: string | null };
export type FilterGroup = { label: string; items: FilterOption[] };

export function toggleId(list: string[], id: string): string[] {
  return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
}

export function setGroupIds(list: string[], ids: string[], checked: boolean): string[] {
  const next = new Set(list);
  for (const id of ids) {
    if (checked) next.add(id);
    else next.delete(id);
  }
  return [...next];
}

const ACCOUNT_GROUP_LABELS: Record<AccountDTO["type"], string> = {
  CASH: "Dinheiro",
  BANK: "Bancos",
  CREDIT_CARD: "Cartões",
};

/** Accounts grouped Dinheiro → Bancos → Cartões; empty groups dropped. */
export function accountFilterGroups(accounts: AccountDTO[]): FilterGroup[] {
  return (["CASH", "BANK", "CREDIT_CARD"] as const)
    .map((type) => ({
      label: ACCOUNT_GROUP_LABELS[type],
      items: accounts.filter((a) => a.type === type).map((a) => ({ id: a.id, name: a.name, icon: null })),
    }))
    .filter((g) => g.items.length > 0);
}

/** Categories under "Receitas"/"Despesas" (only the types asked for); empty groups dropped. */
export function categoryFilterGroups(categories: CategoryDTO[], types: CategoryDTO["type"][] = ["INCOME", "EXPENSE"]): FilterGroup[] {
  return types
    .map((type) => ({
      label: type === "INCOME" ? "Receitas" : "Despesas",
      items: categories.filter((c) => c.type === type).map((c) => ({ id: c.id, name: c.name, icon: c.icon })),
    }))
    .filter((g) => g.items.length > 0);
}

/** Subcategories of the chosen categories (of every category when none is chosen), one group per parent. */
export function subcategoryFilterGroups(categories: CategoryDTO[], selectedCategoryIds: string[]): FilterGroup[] {
  const parents = categories.filter(
    (c) => c.subcategories.length > 0 && (selectedCategoryIds.length === 0 || selectedCategoryIds.includes(c.id))
  );
  return parents.map((c) => ({
    label: `${c.icon ?? ""} ${c.name}`.trim(),
    items: c.subcategories.map((s) => ({ id: s.id, name: s.name, icon: null })),
  }));
}

/** Comma-separated URL list param ("a,b,c") ⇄ string[]. */
export function parseIdList(value: string | null | undefined): string[] {
  return value ? value.split(",").filter(Boolean) : [];
}
