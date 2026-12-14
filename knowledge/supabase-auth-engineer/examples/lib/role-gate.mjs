// The one gate every console function calls first: who is calling (verified token) and may
// they (role read from public.profiles under RLS). Fails closed on every doubt.
export const CONSOLE_ROLES = Object.freeze(["super_admin", "admin"]);   // the allowed set lives here, once
export const KNOWN_ROLES = Object.freeze(["user", "admin", "super_admin"]); // mirrors the CHECK constraint in sql/01-profiles.sql

const BEARER = /^Bearer ([A-Za-z0-9._-]{20,4096})$/;

// Pure decision: given VERIFIED claims and the profile row that RLS returned for that token.
export function decideRole(claims, profile, allowed = CONSOLE_ROLES) {
  if (!profile) return { ok: false, status: 403, code: "no_profile" };
  if (profile.id !== claims.sub) return { ok: false, status: 403, code: "profile_mismatch" }; // RLS should make this impossible; do not trust it blindly
  if (typeof profile.role !== "string" || !KNOWN_ROLES.includes(profile.role)) return { ok: false, status: 403, code: "forbidden_role" };
  if (!allowed.includes(profile.role)) return { ok: false, status: 403, code: "forbidden_role" };
  // Step-up: console roles must have signed in with MFA (TOTP). Supabase puts aal2 in the token only after
  // the second factor, and a Google-only admin has aal1 until they enrol TOTP. Docs: security-supabase-auth R13, D-c.
  if (CONSOLE_ROLES.includes(profile.role) && claims.aal !== "aal2") return { ok: false, status: 403, code: "mfa_required" };
  // email comes from the verified claims. The role comes ONLY from the profile row, never from
  // claims.user_metadata (the user can edit it) or claims.app_metadata.
  return { ok: true, user: { id: claims.sub, email: claims.email ?? null, role: profile.role } };
}

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);

// req: a Request. verify: from createVerifier. fetchProfile(token, userId) -> row | null, run with
// a publishable-key client that carries the user's token so RLS applies; it may throw.
export async function requireRole(req, allowed, { verify, fetchProfile, timeoutMs = 5000 }) {
  const m = BEARER.exec(req.headers.get("authorization") ?? "");
  if (!m) return { ok: false, status: 401, code: "auth_required" };
  const token = m[1];
  const v = await verify(token);
  if (!v.ok) return v.infra ? { ok: false, status: 503, code: "auth_unavailable", detail: v.code } : { ok: false, status: 401, code: "auth_invalid", detail: v.code };
  let profile;
  try { profile = await withTimeout(fetchProfile(token, v.claims.sub), timeoutMs); }
  catch { return { ok: false, status: 503, code: "auth_unavailable" }; }
  return decideRole(v.claims, profile, allowed);
}
