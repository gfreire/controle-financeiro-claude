import { z } from "zod";
import { NAV_IDS, SETTINGS_NAV_ID } from "@/components/layout/nav-items";

/**
 * `profiles.preferences` (migration 0047) — one jsonb for every interface preference, so a new one
 * needs no migration. Parsed leniently on read (`parsePreferences`: a bad value is dropped, never
 * crashes the app) and strictly on write (`navOrderSchema`).
 */
export const navOrderSchema = z
  .array(z.enum(NAV_IDS))
  .max(NAV_IDS.length)
  .refine((ids) => new Set(ids).size === ids.length, "Tela repetida")
  .transform((ids) => ids.filter((id) => id !== SETTINGS_NAV_ID));

export type UserPreferences = { navOrder?: string[] };

export function parsePreferences(raw: unknown): UserPreferences {
  if (!raw || typeof raw !== "object") return {};
  const value = raw as Record<string, unknown>;
  const navOrder = Array.isArray(value.navOrder) ? value.navOrder.filter((id): id is string => typeof id === "string") : undefined;
  return navOrder ? { navOrder } : {};
}
