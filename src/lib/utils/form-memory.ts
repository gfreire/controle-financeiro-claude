/**
 * "Lembrar a última escolha" (auditoria mobile U17): the last account/card and category used in a
 * create form, kept in this browser's localStorage, so the next entry starts pre-filled. Purely a
 * convenience — never sent to the server, and a remembered id that no longer exists (deleted
 * account, another user on the same browser) is ignored by `recallId`. Browser-only: on the
 * server every read returns null and every write is a no-op.
 */

const PREFIX = "form-memory:";

function read(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(PREFIX + key);
  } catch {
    return null;
  }
}

export function remember(key: string, value: string | null | undefined): void {
  if (typeof window === "undefined" || !value) return;
  try {
    window.localStorage.setItem(PREFIX + key, value);
  } catch {
    // storage full or blocked — remembering is optional
  }
}

export function forget(key: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(PREFIX + key);
  } catch {
    // ignore
  }
}

/** The remembered id for `key`, only if it is still one of `validIds`. */
export function recallId(key: string, validIds: string[]): string | null {
  const value = read(key);
  return value && validIds.includes(value) ? value : null;
}
