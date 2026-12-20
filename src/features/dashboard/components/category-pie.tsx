"use client";

import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { Card, CardTitle } from "@/components/ui/card";
import { formatCurrency } from "@/lib/utils/currency";
import { chartTooltipStyle } from "@/components/ui/chart-tooltip";
import { ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import type { CategoryDistributionDTO } from "@/types/dto";
import { useCategoryFilter } from "@/features/dashboard/use-category-filter";

export function CategoryPie({ data, title = "Distribuição por categoria" }: { data: CategoryDistributionDTO[]; title?: string }) {
  const { activeIds, toggle, clear, setGroup } = useCategoryFilter();
  const total = data.reduce((sum, d) => sum + d.total, 0);

  // "Outras N categorias" (groupedCategoryIds) selects/deselects every category it groups at once.
  function isActive(entry: CategoryDistributionDTO) {
    return entry.groupedCategoryIds
      ? entry.groupedCategoryIds.some((id) => activeIds.includes(id))
      : activeIds.includes(entry.categoryId);
  }
  function select(entry: CategoryDistributionDTO) {
    if (!entry.groupedCategoryIds) return toggle(entry.categoryId);
    const allActive = entry.groupedCategoryIds.every((id) => activeIds.includes(id));
    setGroup(entry.groupedCategoryIds, !allActive);
  }

  return (
    <Card elevation="sm" className={cn(data.length > 0 && "min-h-[320px]")}>
      <div className="flex items-center gap-2">
        {activeIds.length > 0 && (
          <button
            type="button"
            onClick={clear}
            className="flex items-center gap-1 p-1.5 -m-1.5 text-text/50 hover:text-accent"
            aria-label="Limpar filtro de categoria"
          >
            <ArrowLeft className="size-4" strokeWidth={1.5} />
          </button>
        )}
        <CardTitle>{title}</CardTitle>
      </div>
      {data.length === 0 ? (
        <p className="flex-1 text-sm opacity-60">Sem lançamentos no período.</p>
      ) : (
        <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-[1fr_auto]">
          <div className="relative h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data}
                  dataKey="total"
                  nameKey="categoryName"
                  innerRadius="55%"
                  outerRadius="85%"
                  paddingAngle={1}
                  onClick={(entry: unknown) => select(entry as CategoryDistributionDTO)}
                  cursor="pointer"
                >
                  {data.map((entry) => (
                    <Cell
                      key={entry.categoryId}
                      fill={entry.color}
                      stroke="var(--color-bg)"
                      strokeWidth={1}
                      opacity={activeIds.length === 0 || isActive(entry) ? 1 : 0.35}
                    />
                  ))}
                </Pie>
                <Tooltip formatter={(value) => formatCurrency(Number(value))} {...chartTooltipStyle} />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-lg font-semibold tabular-nums">{formatCurrency(total)}</span>
              <span className="text-[11px] opacity-60">total</span>
            </div>
          </div>
          <ul className="flex flex-col gap-1.5 text-xs">
            {/* Every slice is listed (the service caps it at 10, "Outras N categorias" included), so the legend
                always adds up to the total in the middle. */}
            {data.map((entry) => {
              const active = isActive(entry);
              return (
                <li
                  key={entry.categoryId}
                  className={`flex cursor-pointer items-center gap-1.5 ${activeIds.length > 0 && !active ? "opacity-40" : ""}`}
                  onClick={() => select(entry)}
                >
                  <span className="size-2.5 shrink-0" style={{ background: entry.color }} />
                  <span className="flex-1 truncate">{entry.icon} {entry.categoryName}</span>
                  <span className="opacity-60 tabular-nums">{formatCurrency(entry.total)}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Card>
  );
}
