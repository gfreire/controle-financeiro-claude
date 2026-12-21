"use client";

import { useState, useEffect } from "react";
import type { AccountDTO, CategoryDTO } from "@/types/dto";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { CategoryCheckboxFilter } from "@/components/ui/category-checkbox-filter";
import { useUrlFilters } from "@/components/ui/use-url-filters";
import { categoryFilterGroups, setGroupIds, subcategoryFilterGroups, toggleId } from "@/lib/utils/filter-groups";

/**
 * Cards list filters. Cards, categories and subcategories are multi-select, like the dashboard
 * (owner, 2026-12-21) — comma-separated in the existing `cardId` / `categoryId` / `subcategoryId`
 * params. List-only: they never change the invoice figures or the charts.
 */
export function CardFilters({ cards, categories }: { cards: AccountDTO[]; categories: CategoryDTO[] }) {
  const { searchParams, list, setParams } = useUrlFilters();
  const setParam = (key: string, value: string | null) => setParams({ [key]: value });

  const cardIds = list("cardId");
  const categoryIds = list("categoryId");
  const expenseCategories = categories.filter((c) => c.type === "EXPENSE");
  const subcategoryGroups = subcategoryFilterGroups(expenseCategories, categoryIds);
  const offered = new Set(subcategoryGroups.flatMap((g) => g.items.map((i) => i.id)));
  const subcategoryIds = list("subcategoryId").filter((id) => offered.has(id));
  const activePurchaseType = searchParams.get("purchaseType") ?? "";

  function setCategories(next: string[]) {
    const stillOffered = new Set(subcategoryFilterGroups(expenseCategories, next).flatMap((g) => g.items.map((i) => i.id)));
    setParams({ categoryId: next, subcategoryId: subcategoryIds.filter((id) => stillOffered.has(id)) });
  }

  // Mirrors the "q" URL param into local state so typing can be debounced before it hits the URL
  // (see the write-back effect below), while still picking up external changes to "q" (e.g.
  // "Limpar filtros") — done via the React-recommended "adjust state during render" pattern
  // instead of a useEffect, since setState-in-effect triggers an extra render for no benefit here.
  const urlQ = searchParams.get("q") ?? "";
  const [q, setQ] = useState(urlQ);
  const [syncedQ, setSyncedQ] = useState(urlQ);
  if (urlQ !== syncedQ) {
    setSyncedQ(urlQ);
    setQ(urlQ);
  }

  useEffect(() => {
    const timeout = setTimeout(() => {
      if (q !== (searchParams.get("q") ?? "")) setParam("q", q || null);
    }, 300);
    return () => clearTimeout(timeout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <CategoryCheckboxFilter
        groups={[{ label: "Cartões", items: cards.map((c) => ({ id: c.id, name: c.name, icon: null })) }]}
        activeIds={cardIds}
        onToggle={(id) => setParams({ cardId: toggleId(cardIds, id) })}
        onClear={() => setParams({ cardId: null })}
        placeholder="Todos os cartões"
        countLabel={(n) => `${n} cartões`}
        triggerClassName="w-40"
      />

      <CategoryCheckboxFilter
        groups={categoryFilterGroups(categories, ["EXPENSE"])}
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

      <Select value={activePurchaseType || "ALL"} onValueChange={(v) => setParam("purchaseType", v === "ALL" ? null : v)}>
        <SelectTrigger className="w-40"><SelectValue placeholder="Tipo de compra" /></SelectTrigger>
        <SelectContent>
          <SelectItem value="ALL">Todas as compras</SelectItem>
          <SelectItem value="single">À vista</SelectItem>
          <SelectItem value="installment">Parceladas</SelectItem>
        </SelectContent>
      </Select>

      <Input placeholder="Buscar..." value={q} onChange={(e) => setQ(e.target.value)} className="h-9 w-40" />

      {(cardIds.length || categoryIds.length || subcategoryIds.length || activePurchaseType || q) ? (
        <button
          onClick={() => setParams({ cardId: null, categoryId: null, subcategoryId: null, purchaseType: null, q: null })}
          className="p-1.5 -m-1.5 text-xs text-accent hover:underline"
        >
          Limpar filtros
        </button>
      ) : null}
    </div>
  );
}
