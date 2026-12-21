"use client";

import type { AccountDTO, CategoryDTO } from "@/types/dto";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CategoryCheckboxFilter } from "@/components/ui/category-checkbox-filter";
import { useUrlFilters } from "@/components/ui/use-url-filters";
import { accountFilterGroups, categoryFilterGroups, setGroupIds, subcategoryFilterGroups, toggleId } from "@/lib/utils/filter-groups";

/**
 * Movimentações filters. Accounts, categories and subcategories are multi-select, like the
 * dashboard's category filter (owner, 2026-12-21: "aceitar mais valores tanto de contas ou
 * categorias") — comma-separated in the existing `accountId` / `categoryId` / `subcategoryId`
 * params, so an old single-id link still works.
 */
export function TransactionFilters({ accounts, categories }: { accounts: AccountDTO[]; categories: CategoryDTO[] }) {
  const { searchParams, list, setParams } = useUrlFilters();

  const activeType = searchParams.get("type") ?? "";
  const accountIds = list("accountId");
  const categoryIds = list("categoryId");
  const subcategoryGroups = subcategoryFilterGroups(categories, categoryIds);
  const offered = new Set(subcategoryGroups.flatMap((g) => g.items.map((i) => i.id)));
  const subcategoryIds = list("subcategoryId").filter((id) => offered.has(id));

  // Changing categories drops subcategories that no longer belong to the selection.
  function setCategories(next: string[]) {
    const stillOffered = new Set(subcategoryFilterGroups(categories, next).flatMap((g) => g.items.map((i) => i.id)));
    setParams({ categoryId: next, subcategoryId: subcategoryIds.filter((id) => stillOffered.has(id)) });
  }

  const hasFilters = activeType || accountIds.length || categoryIds.length || subcategoryIds.length;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <CategoryCheckboxFilter
        groups={accountFilterGroups(accounts)}
        activeIds={accountIds}
        onToggle={(id) => setParams({ accountId: toggleId(accountIds, id) })}
        onToggleGroup={(ids, checked) => setParams({ accountId: setGroupIds(accountIds, ids, checked) })}
        onClear={() => setParams({ accountId: null })}
        placeholder="Todas as contas"
        countLabel={(n) => `${n} contas`}
      />

      <Select value={activeType || "ALL"} onValueChange={(v) => setParams({ type: v === "ALL" ? null : v })}>
        <SelectTrigger className="w-36"><SelectValue placeholder="Tipo" /></SelectTrigger>
        <SelectContent>
          <SelectItem value="ALL">Todos os tipos</SelectItem>
          <SelectItem value="INCOME">Receitas</SelectItem>
          <SelectItem value="EXPENSE">Despesas</SelectItem>
          <SelectItem value="TRANSFER">Transferências</SelectItem>
          <SelectItem value="CREDIT_CARD_PAYMENT">Pagamento de Cartão</SelectItem>
          <SelectItem value="RESERVE">Aportes para metas</SelectItem>
          <SelectItem value="REDEEM">Resgates de metas</SelectItem>
        </SelectContent>
      </Select>

      <CategoryCheckboxFilter
        groups={categoryFilterGroups(categories)}
        activeIds={categoryIds}
        onToggle={(id) => setCategories(toggleId(categoryIds, id))}
        onToggleGroup={(ids, checked) => setCategories(setGroupIds(categoryIds, ids, checked))}
        onClear={() => setCategories([])}
      />

      {categoryIds.length > 0 && subcategoryGroups.length > 0 && (
        <CategoryCheckboxFilter
          groups={subcategoryGroups}
          activeIds={subcategoryIds}
          onToggle={(id) => setParams({ subcategoryId: toggleId(subcategoryIds, id) })}
          onClear={() => setParams({ subcategoryId: null })}
          placeholder="Todas as subcategorias"
          countLabel={(n) => `${n} subcategorias`}
        />
      )}

      {hasFilters ? (
        <button
          onClick={() => setParams({ type: null, accountId: null, categoryId: null, subcategoryId: null })}
          className="p-1.5 -m-1.5 text-xs text-accent hover:underline"
        >
          Limpar filtros
        </button>
      ) : null}
    </div>
  );
}
