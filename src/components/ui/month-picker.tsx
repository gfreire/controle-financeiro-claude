"use client";

import { useEffect, useRef } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { addMonthsToIsoDate, formatMonthLabel, monthKey, todayIso } from "@/lib/utils/date";

/**
 * Shared month browser: prev/next arrows + a label that also opens the native
 * month picker. The overlaid <input type="month"> only reacts to clicks on the
 * browser's own calendar-icon hit area (not the full field), which usually lands
 * near the right edge — clicking the label text itself did nothing. Triggering
 * showPicker() from the wrapper's onClick makes the whole label clickable.
 */
export function MonthPicker({ month, onChange }: { month: string; onChange: (month: string) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const isCurrentMonth = month === monthKey(todayIso());
  const goTo = (delta: number) => onChange(monthKey(addMonthsToIsoDate(`${month}-01`, delta)));
  useSwipeMonth(goTo);

  function openPicker() {
    const input = inputRef.current;
    if (!input) return;
    if (typeof input.showPicker === "function") input.showPicker();
    else input.focus();
  }

  return (
    <div className="flex items-center gap-2">
      <div className="flex items-center border border-divider">
        <button
          onClick={() => goTo(-1)}
          className="p-2.5 hover:bg-text/[0.06] sm:p-1.5"
          aria-label="Mês anterior"
        >
          <ChevronLeft className="size-4" strokeWidth={1.5} />
        </button>
        <span
          onClick={openPicker}
          className="relative flex min-w-[9rem] cursor-pointer items-center justify-center px-1 text-center text-base font-medium capitalize sm:text-[13px] hover:bg-text/[0.06]"
        >
          {formatMonthLabel(month)}
          <input
            ref={inputRef}
            type="month"
            value={month}
            onChange={(e) => e.target.value && onChange(e.target.value)}
            className="absolute inset-0 h-full w-full cursor-pointer text-base opacity-0"
            aria-label="Escolher mês"
            title="Escolher mês"
          />
        </span>
        <button
          onClick={() => goTo(1)}
          className="p-2.5 hover:bg-text/[0.06] sm:p-1.5"
          aria-label="Próximo mês"
        >
          <ChevronRight className="size-4" strokeWidth={1.5} />
        </button>
      </div>
      {!isCurrentMonth && (
        <button onClick={() => onChange(monthKey(todayIso()))} className="p-1.5 -m-1.5 text-xs text-accent hover:underline">
          Hoje
        </button>
      )}
    </div>
  );
}

/**
 * Swipe left/right anywhere on the page to change month (auditoria U16) — touch screens only.
 * Ignored when the gesture starts near a screen edge (iOS back/forward), inside a dialog or a form
 * field, or inside something that scrolls sideways (the reports' charts), and when it isn't a
 * clear, quick horizontal flick.
 */
function useSwipeMonth(goTo: (delta: number) => void) {
  const goToRef = useRef(goTo);
  useEffect(() => {
    goToRef.current = goTo;
  });

  useEffect(() => {
    let start: { x: number; y: number; t: number } | null = null;

    function onStart(e: TouchEvent) {
      start = null;
      if (e.touches.length !== 1) return;
      const touch = e.touches[0];
      if (touch.clientX < 24 || touch.clientX > window.innerWidth - 24) return;
      if (!(e.target instanceof Element) || isSwipeExcluded(e.target)) return;
      start = { x: touch.clientX, y: touch.clientY, t: Date.now() };
    }

    function onEnd(e: TouchEvent) {
      if (!start) return;
      const touch = e.changedTouches[0];
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;
      const quick = Date.now() - start.t < 600;
      start = null;
      if (!quick || Math.abs(dx) < 80 || Math.abs(dy) > 50 || Math.abs(dx) < Math.abs(dy) * 2) return;
      goToRef.current(dx < 0 ? 1 : -1);
    }

    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchend", onEnd, { passive: true });
    return () => {
      document.removeEventListener("touchstart", onStart);
      document.removeEventListener("touchend", onEnd);
    };
  }, []);
}

function isSwipeExcluded(target: Element): boolean {
  if (target.closest('[role="dialog"], [role="listbox"], [role="menu"], input, textarea, select')) return true;
  for (let el: Element | null = target; el && el !== document.body; el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth + 1) {
      const overflowX = getComputedStyle(el).overflowX;
      if (overflowX === "auto" || overflowX === "scroll") return true;
    }
  }
  return false;
}
