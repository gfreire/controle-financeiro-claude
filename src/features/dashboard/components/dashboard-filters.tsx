"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useCallback } from "react";
import type { AccountDTO, CategoryDTO } from "@/types/dto";
import { monthKey, todayIso } from "@/lib/utils/date";
import { CategoryCheckboxFilter } from "@/components/ui/category-checkbox-filter";
import { accountFilterGroups, parseIdList, setGroupIds, toggleId } from "@/lib/utils/filter-groups";
import { MonthPicker } from "@/components/ui/month-picker";
import { useNavigationProgress } from "@/components/providers/navigation-progress";
import { CategoryMultiSelect } from "@/features/dashboard/components/category-multi-select";

/**
 * Single-month dashboard controls: a month browser plus category/account/type filters. The
 * period presets (Mês / 3 meses / … / Personalizado) were removed 2026-08-28 — the user found
 * them heavy for this screen and plans a separate reports tab for multi-period analysis.
 */
export function DashboardFilters({
  month,
  accounts,
  categories,
}: {
  /** Server-resolved viewed month — the Dashboard may auto-advance to next month when every
   *  current-month expense is paid; fall back to it when the URL has no explicit `?month=`. */
  month?: string;
  accounts: AccountDTO[];
  categories: CategoryDTO[];
}) {
  const { navigate } = useNavigationProgress();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const setParam = useCallback(
    (key: string, value: string | null) => {
      const params = new URLSearchParams(searchParams.toString());
      if (value === null || value === "") params.delete(key);
      else params.set(key, value);
      navigate(`${pathname}?${params.toString()}`);
    },
    [pathname, navigate, searchParams]
  );

  const activeAccountIds = parseIdList(searchParams.get("accounts"));
  const activeCategoryIds = (searchParams.get("categories") ?? "").split(",").filter(Boolean);
  const currentMonth = searchParams.get("month") ?? month ?? monthKey(todayIso());

  return (
    <div className="flex flex-wrap items-center gap-2">
      {/* Month-by-month browser — the only period control on the dashboard now. */}
      <MonthPicker month={currentMonth} onChange={(value) => setParam("month", value)} />

      {/* "Tipo" (Receitas/Despesas) was folded into the category filter's group checkboxes
          on 2026-08-28 — selecting a whole "Receitas"/"Despesas" group is the new "só receitas"
          / "só despesas". */}

      {/* Multi-select, like the category filter (owner, 2026-12-21) — `accounts` was already a
          comma-separated list in DashboardFilters, only the picker was single. */}
      <CategoryCheckboxFilter
        groups={accountFilterGroups(accounts)}
        activeIds={activeAccountIds}
        onToggle={(id) => setParam("accounts", toggleId(activeAccountIds, id).join(","))}
        onToggleGroup={(ids, checked) => setParam("accounts", setGroupIds(activeAccountIds, ids, checked).join(","))}
        onClear={() => setParam("accounts", null)}
        placeholder="Todas as contas"
        countLabel={(n) => `${n} contas`}
        triggerClassName="w-40"
      />

      <CategoryMultiSelect categories={categories} />

      {(activeAccountIds.length > 0 || activeCategoryIds.length > 0) && (
        <button
          onClick={() => {
            const params = new URLSearchParams(searchParams.toString());
            params.delete("accounts");
            params.delete("categories");
            params.delete("subcategories");
            params.delete("type");
            navigate(`${pathname}?${params.toString()}`);
          }}
          className="p-1.5 -m-1.5 text-xs text-accent hover:underline"
        >
          Limpar filtros
        </button>
      )}
    </div>
  );
}
