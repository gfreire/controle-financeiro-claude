"use client";

import { useState, type ReactNode } from "react";
import { SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogActions, DialogContent, DialogTitle } from "@/components/ui/dialog";

/**
 * List-page filters (auditoria U7). From `sm:` up they sit inline, as before. On a phone they
 * took two or three rows before the first number, so there they collapse into one "Filtros (N)"
 * button — N = how many filters are active — that opens a bottom sheet with the same controls
 * stacked full width, like the report's "Editar filtros". Each control still applies as soon as
 * it changes (URL params); "Ver resultados" just closes the sheet.
 */
export function FiltersBar({
  activeCount,
  onClear,
  children,
  leading,
}: {
  activeCount: number;
  onClear: () => void;
  children: ReactNode;
  /** Shown before the filters on every width (e.g. the dashboard's month picker). */
  leading?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const clearButton =
    activeCount > 0 ? (
      <button type="button" onClick={onClear} className="-m-1.5 p-1.5 text-xs text-accent hover:underline">
        Limpar filtros
      </button>
    ) : null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {leading}

      <div className="hidden flex-wrap items-center gap-2 sm:flex">
        {children}
        {clearButton}
      </div>

      <div className="flex items-center gap-3 sm:hidden">
        <Button variant="secondary" onClick={() => setOpen(true)} aria-haspopup="dialog">
          <SlidersHorizontal className="size-4" strokeWidth={1.5} />
          Filtros{activeCount > 0 ? ` (${activeCount})` : ""}
        </Button>
        {clearButton}
      </div>

      {open && (
        <Dialog open onOpenChange={setOpen}>
          <DialogContent aria-describedby={undefined}>
            <DialogTitle>Filtros</DialogTitle>
            {/* `*:!w-full`: each control keeps its own desktop width class; here every one spans the sheet. */}
            <div className="flex flex-col gap-2 *:!w-full">{children}</div>
            <DialogActions>
              {activeCount > 0 && (
                <Button variant="secondary" onClick={onClear}>
                  Limpar
                </Button>
              )}
              <Button onClick={() => setOpen(false)}>Ver resultados</Button>
            </DialogActions>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
