// The ONE place role names live on the server (supabase-rls-and-roles skill, ADR 0009/0010,
// docs/security-supabase-auth.md R3). No other file may list role names.
//
// KNOWN_ROLES mirrors the CHECK constraint on public.profiles.role
// (knowledge/supabase-auth-engineer/examples/sql/01-profiles.sql). CONSOLE_ROLES must be a subset.
//
// Project lead decision (2026-12-14, CLAUDE.md D5): only `super_admin` may open the Agents page,
// chat or Approve. `admin` is a known role with no console access. Changing this set needs the
// project lead and an ADR.

export const KNOWN_ROLES = Object.freeze(["user", "admin", "super_admin"] as const);
export type Role = (typeof KNOWN_ROLES)[number];

export const CONSOLE_ROLES: readonly Role[] = Object.freeze(["super_admin"] as const);

/** Exact, case-sensitive match. "Admin", " admin", "", null and anything else are not roles. */
export function isKnownRole(value: unknown): value is Role {
  return typeof value === "string" && (KNOWN_ROLES as readonly string[]).includes(value);
}

/** True only for a known role that is in CONSOLE_ROLES. */
export function isConsoleRole(value: unknown): value is Role {
  return isKnownRole(value) && CONSOLE_ROLES.includes(value);
}
