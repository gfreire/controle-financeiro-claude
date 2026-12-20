import { use } from "react";

const REACT_LAZY_TYPE = Symbol.for("react.lazy");

type LazyNode = { $$typeof: symbol; _payload: PromiseLike<unknown> };

function isLazyNode(node: unknown): node is LazyNode {
  if (typeof node !== "object" || node === null) return false;
  const candidate = node as { $$typeof?: unknown; _payload?: { then?: unknown } };
  return candidate.$$typeof === REACT_LAZY_TYPE && typeof candidate._payload?.then === "function";
}

/**
 * A Server Component that passes an element as a prop (`trigger={<button>…</button>}`) can hand
 * the client an RSC lazy reference instead of the element — sometimes a lazy wrapping another
 * lazy, when the element was still waiting on its own children. Radix's `asChild` Slot unwraps
 * only one level, then throws "Primitive.button failed to slot onto its children" and the whole
 * screen falls into the error boundary (it happened on /reservoirs: the "Editar acúmulo" pencil).
 * Every level is unwrapped here first; `use` suspends until a pending one arrives.
 */
export function useResolvedChild(node: React.ReactNode): React.ReactNode {
  let current: unknown = node;
  while (isLazyNode(current)) current = use(current._payload);
  return current as React.ReactNode;
}
