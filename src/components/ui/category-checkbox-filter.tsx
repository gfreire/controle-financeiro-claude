"use client";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Checkbox } from "@/components/ui/checkbox";
import { ChevronDown } from "lucide-react";

import type { ReactNode } from "react";

type CategoryOption = { id: string; icon: ReactNode; name: string };

/**
 * Generic additive/multi-select checkbox popover — check one to isolate it, check another to add
 * it, uncheck to drop it. Used for every category filter (dashboard, Movimentações, Cartões, the
 * Cards evolution chart), for subcategories, and for the account/card filters (`countLabel`).
 */
export function CategoryCheckboxFilter({
  groups,
  activeIds,
  onToggle,
  onToggleGroup,
  onClear,
  placeholder = "Todas as categorias",
  triggerClassName = "w-44",
  countLabel = (n) => (n === 1 ? "1 categoria" : `${n} categorias`),
}: {
  groups: { label: string; items: CategoryOption[] }[];
  activeIds: string[];
  onToggle: (id: string) => void;
  /** When provided, each group label gets a select-all checkbox (checked / indeterminate / off). */
  onToggleGroup?: (ids: string[], nextChecked: boolean) => void;
  onClear: () => void;
  placeholder?: string;
  triggerClassName?: string;
  /** Trigger text for a selection, e.g. n => `${n} contas`. A single pick shows its own name. */
  countLabel?: (n: number) => string;
}) {
  const single = activeIds.length === 1 ? groups.flatMap((g) => g.items).find((i) => i.id === activeIds[0]) : undefined;
  const label = activeIds.length === 0 ? placeholder : single ? single.name : countLabel(activeIds.length);

  return (
    <Popover>
      <PopoverTrigger
        className={`flex h-9 items-center justify-between border border-divider bg-surface px-2.5 text-sm hover:border-text/45 data-[state=open]:border-accent ${triggerClassName}`}
      >
        <span className={`min-w-0 truncate ${activeIds.length === 0 ? "text-text/70" : ""}`}>{label}</span>
        <ChevronDown className="size-4 shrink-0 opacity-70" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-56 p-0">
        <div className="max-h-72 overflow-y-auto p-2">
          {activeIds.length > 0 && (
            <button type="button" onClick={onClear} className="mb-1 w-full p-1 text-left text-xs text-accent hover:underline">
              Limpar seleção
            </button>
          )}
          {groups.map((group) => {
            const groupIds = group.items.map((c) => c.id);
            const selectedInGroup = groupIds.filter((id) => activeIds.includes(id)).length;
            const groupState: boolean | "indeterminate" =
              selectedInGroup === 0 ? false : selectedInGroup === groupIds.length ? true : "indeterminate";
            return (
            <div key={group.label}>
              {groups.length > 1 &&
                (onToggleGroup && groupIds.length > 0 ? (
                  <label className="flex cursor-pointer items-center gap-2 px-1 py-1 text-xs font-semibold uppercase tracking-wide opacity-70 hover:bg-text/[0.04]">
                    <Checkbox checked={groupState} onCheckedChange={() => onToggleGroup(groupIds, groupState !== true)} />
                    <span>{group.label}</span>
                  </label>
                ) : (
                  <p className="px-1 py-1 text-xs font-semibold uppercase tracking-wide opacity-70">{group.label}</p>
                ))}
              {group.items.map((c) => (
                <label key={c.id} className="flex cursor-pointer items-center gap-2 px-1 py-1.5 text-sm hover:bg-text/[0.04]">
                  <Checkbox checked={activeIds.includes(c.id)} onCheckedChange={() => onToggle(c.id)} />
                  <span className="flex flex-1 items-center gap-1.5 truncate">{c.icon} {c.name}</span>
                </label>
              ))}
            </div>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
