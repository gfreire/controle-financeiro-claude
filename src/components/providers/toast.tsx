"use client";

import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Check, X } from "lucide-react";

/**
 * Feedback after a save (auditoria mobile U5): a short message at the bottom of the screen, above
 * the bottom nav, that fades on its own. Mounted once in the (app) layout; `useToast()` outside it
 * (onboarding) is a no-op, so forms shared with onboarding can call it unconditionally; `showToast()`
 * (below) does the same without a hook, for code that isn't a component body.
 * Optional `action` is a link ("Ver") — e.g. a card purchase that landed on another invoice month.
 */

type ToastAction = { label: string; href: string };
type ToastInput = { message: string; action?: ToastAction };
type ShowToast = (message: string, action?: ToastAction) => void;

const ToastContext = createContext<ShowToast>(() => {});

export function useToast(): ShowToast {
  return useContext(ToastContext);
}

const DURATION_MS = 4000;
const TOAST_EVENT = "app:toast";

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<(ToastInput & { id: number }) | null>(null);
  const timer = useRef<number | null>(null);

  const show = useCallback<ShowToast>((message, action) => {
    if (timer.current) window.clearTimeout(timer.current);
    setToast({ message, action, id: Date.now() });
    timer.current = window.setTimeout(() => setToast(null), action ? DURATION_MS + 2000 : DURATION_MS);
  }, []);

  useEffect(() => {
    const onEvent = (e: Event) => {
      const { message, action } = (e as CustomEvent<ToastInput>).detail;
      show(message, action);
    };
    window.addEventListener(TOAST_EVENT, onEvent);
    return () => {
      window.removeEventListener(TOAST_EVENT, onEvent);
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [show]);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-20 z-[60] flex justify-center px-4 standalone:max-md:bottom-24 md:bottom-6"
      >
        {toast && (
          <div
            key={toast.id}
            role="status"
            className="pointer-events-auto flex max-w-md items-center gap-3 border border-accent bg-surface px-3 py-2.5 text-sm text-text shadow-lg"
          >
            <Check className="size-4 shrink-0 text-success-500" strokeWidth={2} />
            <span className="flex-1">{toast.message}</span>
            {toast.action && (
              <Link href={toast.action.href} onClick={() => setToast(null)} className="font-heading font-semibold text-accent underline underline-offset-2">
                {toast.action.label}
              </Link>
            )}
            <button type="button" aria-label="Fechar aviso" onClick={() => setToast(null)} className="opacity-70 hover:opacity-100">
              <X className="size-4" strokeWidth={1.5} />
            </button>
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}

/** Same as `useToast()`, callable from any client code (no hook): dispatches to the mounted provider. */
export function showToast(message: string, action?: ToastAction) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<ToastInput>(TOAST_EVENT, { detail: { message, action } }));
}
