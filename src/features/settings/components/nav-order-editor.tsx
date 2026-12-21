"use client";

import { useState, useTransition } from "react";
import { ArrowDown, ArrowUp, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { showToast } from "@/components/providers/toast";
import { ALL_NAV, BOTTOM_BAR_SIZE, SETTINGS_NAV_ID, resolveNavOrder, type NavId } from "@/components/layout/nav-items";
import { saveNavOrderAction } from "@/features/settings/actions";
import { cn } from "@/lib/utils/cn";

const DEFAULT_IDS = resolveNavOrder(undefined).map((item) => item.id).filter((id) => id !== SETTINGS_NAV_ID);

/**
 * Configurações → "Menu": reorder the screens with ↑/↓ (dragging is unreliable with a thumb). The
 * first BOTTOM_BAR_SIZE go in the phone's bottom bar, the rest under "Mais"; the desktop sidebar
 * follows the same order. Configurações is pinned last and not listed as movable.
 */
export function NavOrderEditor({ initialIds }: { initialIds: NavId[] }) {
  const startIds = initialIds.filter((id) => id !== SETTINGS_NAV_ID);
  const [ids, setIds] = useState<NavId[]>(startIds);
  const [savedIds, setSavedIds] = useState<NavId[]>(startIds);
  const [pending, startTransition] = useTransition();
  const dirty = ids.join() !== savedIds.join();
  const isDefault = ids.join() === DEFAULT_IDS.join();

  function move(index: number, delta: -1 | 1) {
    const target = index + delta;
    if (target < 0 || target >= ids.length) return;
    const next = [...ids];
    [next[index], next[target]] = [next[target], next[index]];
    setIds(next);
  }

  function save(next: NavId[] | null) {
    startTransition(async () => {
      await saveNavOrderAction(next);
      const applied = next ?? DEFAULT_IDS;
      setIds(applied);
      setSavedIds(applied);
      showToast("Ordem do menu salva");
    });
  }

  const settings = ALL_NAV.find((item) => item.id === SETTINGS_NAV_ID)!;

  return (
    <div className="flex flex-col gap-3">
      <ol className="flex max-w-md flex-col border border-divider">
        {ids.map((id, index) => {
          const item = ALL_NAV.find((nav) => nav.id === id)!;
          const Icon = item.icon;
          const header =
            index === 0 ? "Na barra de baixo do celular" : index === BOTTOM_BAR_SIZE ? "No “Mais” do celular" : null;
          return (
            <li key={id} className="flex flex-col">
              {header && (
                <span className={cn("bg-text/[0.04] px-3 py-1.5 text-xs font-semibold uppercase tracking-wide opacity-70", index > 0 && "border-t border-divider")}>
                  {header}
                </span>
              )}
              <div className="flex items-center gap-2 border-t border-divider px-3 py-1 first:border-t-0">
                <Icon className="size-4 shrink-0" strokeWidth={1.5} />
                <span className="min-w-0 flex-1 truncate text-sm">{item.label}</span>
                <button
                  type="button"
                  aria-label={`Subir ${item.label}`}
                  disabled={index === 0 || pending}
                  onClick={() => move(index, -1)}
                  className="p-2.5 disabled:opacity-25"
                >
                  <ArrowUp className="size-4" strokeWidth={1.5} />
                </button>
                <button
                  type="button"
                  aria-label={`Descer ${item.label}`}
                  disabled={index === ids.length - 1 || pending}
                  onClick={() => move(index, 1)}
                  className="p-2.5 disabled:opacity-25"
                >
                  <ArrowDown className="size-4" strokeWidth={1.5} />
                </button>
              </div>
            </li>
          );
        })}
        <li className="flex items-center gap-2 border-t border-divider px-3 py-3 opacity-60">
          <settings.icon className="size-4 shrink-0" strokeWidth={1.5} />
          <span className="flex-1 text-sm">{settings.label}</span>
          <Lock className="size-3.5" strokeWidth={1.5} aria-label="Sempre por último" />
        </li>
      </ol>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={!dirty || pending} onClick={() => save(ids)}>
          {pending ? "Salvando..." : "Salvar ordem"}
        </Button>
        <Button size="sm" variant="secondary" disabled={isDefault || pending} onClick={() => save(null)}>
          Restaurar padrão
        </Button>
      </div>
    </div>
  );
}
