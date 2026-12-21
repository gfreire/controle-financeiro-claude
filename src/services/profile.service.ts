import { createClient } from "@/lib/supabase/server";
import { getUser } from "@/lib/auth/getUser";
import { parsePreferences, type UserPreferences } from "@/lib/validations/preferences";
import type { ProfileDTO } from "@/types/dto";

export type { ProfileDTO };

const PROFILE_COLUMNS = "name, email, phone, onboarding_completed, preferences";

type ProfileRow = { name: string | null; email: string | null; phone: string | null; onboarding_completed: boolean; preferences: unknown };

function toProfileDTO(row: ProfileRow): ProfileDTO {
  return {
    name: row.name, email: row.email, phone: row.phone, onboardingCompleted: row.onboarding_completed,
    preferences: parsePreferences(row.preferences),
  };
}

/**
 * Self-healing: the profiles row normally comes from the on_auth_user_created DB trigger
 * (supabase/migrations/0003_profile_trigger.sql), but any account created before that trigger
 * existed has no row to find. Rather than crash on `.single()` for those accounts forever,
 * fall back to creating the row lazily on first read.
 */
export async function getProfile(): Promise<ProfileDTO> {
  const supabase = await createClient();
  const user = await getUser();

  const { data, error } = await supabase
    .from("profiles")
    .select(PROFILE_COLUMNS)
    .eq("user_id", user.id)
    .maybeSingle();
  if (error) throw new Error(error.message);

  if (data) {
    return toProfileDTO(data);
  }

  const name = (user.user_metadata?.name as string | undefined) ?? null;
  const { data: created, error: insertError } = await supabase
    .from("profiles")
    .insert({ user_id: user.id, name, email: user.email ?? null })
    .select(PROFILE_COLUMNS)
    .single();
  if (insertError) throw new Error(insertError.message);

  return toProfileDTO(created);
}

export async function updateProfile(input: { name?: string; phone?: string }): Promise<void> {
  const supabase = await createClient();
  const user = await getUser();
  const { error } = await supabase.from("profiles").update(input).eq("user_id", user.id);
  if (error) throw new Error(error.message);
}

export async function markOnboardingCompleted(): Promise<void> {
  const supabase = await createClient();
  const user = await getUser();
  const { error } = await supabase.from("profiles").update({ onboarding_completed: true }).eq("user_id", user.id);
  if (error) throw new Error(error.message);
}

/**
 * Merges `patch` into profiles.preferences (other keys kept). Read-modify-write: fine for a
 * per-user setting edited from one screen at a time.
 */
export async function updatePreferences(patch: Partial<UserPreferences>): Promise<void> {
  const supabase = await createClient();
  const user = await getUser();
  const { data, error } = await supabase.from("profiles").select("preferences").eq("user_id", user.id).single();
  if (error) throw new Error(error.message);
  const current = data.preferences && typeof data.preferences === "object" ? (data.preferences as Record<string, unknown>) : {};
  const { error: updateError } = await supabase
    .from("profiles")
    .update({ preferences: { ...current, ...patch } })
    .eq("user_id", user.id);
  if (updateError) throw new Error(updateError.message);
}
