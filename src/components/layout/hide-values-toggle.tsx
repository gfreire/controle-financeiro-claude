"use client";

import { useEffect, useState } from "react";
import { Eye, EyeOff } from "lucide-react";

const STORAGE_KEY = "hide-values";

/**
 * "Ocultar valores" (auditoria F4): the eye in the header swaps every money figure on screen for
 * a solid bar — to open the app on the bus or at work. Preference per device (localStorage).
 *
 * Done on the rendered page, not in `formatCurrency`: that helper is pure and also runs on the
 * server, which can't see a device preference, and ~180 call sites render money. See
 * `startMasking`. The root layout's inline script sets
 * `data-hide-values` before the first paint and `globals.css` keeps <main> hidden until the first
 * pass is done, so the real values never flash on load.
 */
export function HideValuesToggle() {
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    // Read once after mount (localStorage isn't available during SSR).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHidden(document.documentElement.hasAttribute("data-hide-values"));
  }, []);

  useEffect(() => {
    if (!hidden) return;
    return startMasking();
  }, [hidden]);

  function toggle() {
    const next = !hidden;
    try {
      if (next) localStorage.setItem(STORAGE_KEY, "1");
      else localStorage.removeItem(STORAGE_KEY);
    } catch {
      // private mode — the toggle still works for this visit
    }
    if (next) document.documentElement.setAttribute("data-hide-values", "");
    else document.documentElement.removeAttribute("data-hide-values");
    setHidden(next);
  }

  const Icon = hidden ? EyeOff : Eye;
  return (
    <button
      type="button"
      onClick={toggle}
      className="-m-1.5 p-1.5 text-text/70 hover:text-accent"
      aria-label={hidden ? "Mostrar valores" : "Ocultar valores"}
      aria-pressed={hidden}
      title={hidden ? "Mostrar valores" : "Ocultar valores"}
    >
      <Icon className="size-5" strokeWidth={1.5} />
    </button>
  );
}

/** "R$ 1.234,56", "-⁠R$ 40,00" (formatCurrency glues the minus with a WORD JOINER) or a bare "1.234,56". */
const MONEY = /-?\u2060?(?:R\$\s?)?-?\d{1,3}(?:\.\d{3})*,\d{2}/g;
const SKIP = new Set(["SCRIPT", "STYLE", "TEXTAREA", "NOSCRIPT"]);
const HIGHLIGHT = "hidden-value";

/**
 * Paints every money amount on the page as a solid bar using the CSS Custom Highlight API
 * (`::highlight(hidden-value)` in globals.css). The DOM text is never touched: rewriting text
 * nodes broke React's hydration of the streamed page ("server rendered text didn't match").
 * Ranges are recomputed on every DOM change, inside the MutationObserver callback (a microtask),
 * so new content is covered before it's painted. Browsers without the API (iOS < 17.2) just keep
 * showing values.
 */
function startMasking(): () => void {
  const root = document.documentElement;
  if (typeof CSS === "undefined" || !("highlights" in CSS) || typeof Highlight === "undefined") {
    root.setAttribute("data-values-masked", "");
    return () => root.removeAttribute("data-values-masked");
  }

  function paint() {
    const highlight = new Highlight();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.nodeValue ?? "";
      if (!text || (n.parentElement && SKIP.has(n.parentElement.tagName))) continue;
      for (const match of text.matchAll(MONEY)) {
        const range = new Range();
        range.setStart(n, match.index);
        range.setEnd(n, match.index + match[0].length);
        highlight.add(range);
      }
    }
    CSS.highlights.set(HIGHLIGHT, highlight);
  }

  paint();
  root.setAttribute("data-values-masked", "");
  const observer = new MutationObserver(paint);
  observer.observe(document.body, { subtree: true, childList: true, characterData: true });

  return () => {
    observer.disconnect();
    CSS.highlights.delete(HIGHLIGHT);
    root.removeAttribute("data-values-masked");
  };
}
