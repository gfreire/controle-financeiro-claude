"use server";

import { revalidatePath } from "next/cache";
import { updatePreferences } from "@/services/profile.service";
import { navOrderSchema } from "@/lib/validations/preferences";

/** Saves the menu order; `null` = back to the default order. */
export async function saveNavOrderAction(ids: string[] | null) {
  const navOrder = ids === null ? [] : navOrderSchema.parse(ids);
  await updatePreferences({ navOrder });
  // The menu lives in the (app) layout, so every page needs the new order.
  revalidatePath("/", "layout");
}
