// The one gate in front of /api/me and every console function (ADR 0009, ADR 0010,
// docs/03 §3.5 and §3.7, docs/security-supabase-auth.md R1–R7, R13, R15).
//
// Order (cheap first, deny early, fail closed):
//   env check → Authorization header → jose verify (ES256/RS256, iss, aud, exp, sub, role, is_anonymous)
//   → profiles row read with the caller's own token (RLS) → role → aal2 (console only).
//
// Only SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY are used. There is no secret key, no service_role key,
// no supabase-js on the server, and no bypass switch of any kind. The role is read from public.profiles on
// every request; never from user_metadata, app_metadata or any token claim, and never cached.
//
// Outbound calls (both plain fetch, so tests can point SUPABASE_URL at a local fake):
//   GET ${SUPABASE_URL}/auth/v1/.well-known/jwks.json             (jose; cached ≤ 10 min, 3 s timeout)
//   GET ${SUPABASE_URL}/rest/v1/profiles?select=id,role&id=eq.<sub>
//       headers: apikey: <publishable key>, Authorization: Bearer <caller's token>, Accept: application/json
//       (5 s timeout, redirects refused)

import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import { error } from "./http";
import { isConsoleRole, isKnownRole } from "./roles";

export type AuthUser = { id: string; email: string | null; role: string; aal: string };
export type AuthResult = { ok: true; user: AuthUser } | { ok: false; response: Response };

// ---------------------------------------------------------------------------------------------
// Fixed codes and user-facing messages (docs/03 §3.5; Wren may finalise the wording, not the codes).
// Messages never say which check failed beyond the code; details go to the log only.
const MESSAGES = {
  auth_required: "Please sign in.",
  auth_invalid: "Your session has ended. Please sign in again.",
  no_profile: "Your account isn't set up yet. Ask the project lead.",
  profile_mismatch: "You don't have access to the Agent Console.",
  forbidden_role: "You don't have access to the Agent Console.",
  mfa_required: "Confirm your sign-in with your authenticator app.",
  auth_unavailable: "Sign-in service is unavailable. Try again in a minute.",
} as const;
type DenyCode = keyof typeof MESSAGES;
const STATUS: Record<DenyCode, number> = {
  auth_required: 401,
  auth_invalid: 401,
  no_profile: 403,
  profile_mismatch: 403,
  forbidden_role: 403,
  mfa_required: 403,
  auth_unavailable: 503,
};

// ---------------------------------------------------------------------------------------------
// Environment. Validated before any fetch (R7). A missing or malformed value is 503 auth_unavailable here,
// and 503 config_missing from /api/config (which reuses readSupabaseEnv).
//
// Accepted SUPABASE_URL forms:
//   https://<20 lowercase letters or digits>.supabase.co     (hosted project; R7)
//   http://127.0.0.1:<port> or http://localhost:<port>       (local fake Supabase for e2e tests only)
// The loopback form only changes WHERE the keys and the profile come from; every check still runs.
// security-expert ruling (Wave C, item 1a): a loopback SUPABASE_URL is accepted ONLY when the site itself
// runs on loopback (process.env.URL is http://127.0.0.1|localhost, as in netlify dev and the e2e host) and
// the Netlify CONTEXT is not a deployed one. On a deployed site (URL https://…, or URL unset, or CONTEXT
// production / deploy-preview / branch-deploy) it is treated as misconfigured: 503, nothing is fetched.
// Custom Supabase domains are not accepted (format unverified, R7).
const HOSTED_URL = /^https:\/\/[a-z0-9]{20}\.supabase\.co$/;
const LOOPBACK_URL = /^http:\/\/(?:127\.0\.0\.1|localhost):\d{1,5}$/;
const PUBLISHABLE_KEY = /^sb_publishable_[A-Za-z0-9_-]{1,200}$/;
const DEPLOYED_CONTEXTS = new Set(["production", "deploy-preview", "branch-deploy"]);

/** True only when this function runs for a local site (netlify dev, the e2e host), never on a deploy. */
export function loopbackAllowed(): boolean {
  if (DEPLOYED_CONTEXTS.has((process.env.CONTEXT ?? "").trim())) return false;
  try {
    const site = new URL(process.env.URL ?? "");
    return site.protocol === "http:" && (site.hostname === "127.0.0.1" || site.hostname === "localhost");
  } catch {
    return false; // URL unset or unparseable: fail closed
  }
}

export type SupabaseEnv = { supabaseUrl: string; publishableKey: string };

/** The two public Supabase values, or null if either is missing or malformed. Never returns anything else. */
export function readSupabaseEnv(): SupabaseEnv | null {
  const rawUrl = (process.env.SUPABASE_URL ?? "").trim().replace(/\/$/, "");
  const key = (process.env.SUPABASE_PUBLISHABLE_KEY ?? "").trim();
  if (!HOSTED_URL.test(rawUrl) && !(LOOPBACK_URL.test(rawUrl) && loopbackAllowed())) return null;
  if (!PUBLISHABLE_KEY.test(key)) return null; // refuses secret keys and legacy JWT-style keys
  return { supabaseUrl: rawUrl, publishableKey: key };
}

// ---------------------------------------------------------------------------------------------
// Token verification (jose; ADR 0010). Port of knowledge/supabase-auth-engineer/examples/lib/verify-token.mjs
// and claims.mjs, which are run and tested there.
const BEARER = /^Bearer ([A-Za-z0-9._-]{20,4096})$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALGORITHMS = ["ES256", "RS256"]; // never HS256 or none
const CLOCK_TOLERANCE_S = 5;
const JWKS_CACHE_MS = 10 * 60_000; // Supabase: do not cache longer than its own 10 min (signing-keys guide)
const JWKS_TIMEOUT_MS = 3_000;
const PROFILE_TIMEOUT_MS = 5_000;
// Key-lookup failures (timeout, non-200, network error, unusable key set) say nothing about the token:
// 503 auth_unavailable. An unknown kid (ERR_JWKS_NO_MATCHING_KEY) is still a bad token: 401.
const INFRA_CODES = new Set(["ERR_JWKS_TIMEOUT", "ERR_JOSE_GENERIC", "ERR_JWKS_INVALID"]);

// One remote key set per project URL, module scope, so warm function instances reuse it (≤ 10 min).
const keySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>();
function keySetFor(supabaseUrl: string) {
  let ks = keySets.get(supabaseUrl);
  if (!ks) {
    ks = createRemoteJWKSet(new URL(`${supabaseUrl}/auth/v1/.well-known/jwks.json`), {
      cacheMaxAge: JWKS_CACHE_MS,
      timeoutDuration: JWKS_TIMEOUT_MS,
    });
    keySets.set(supabaseUrl, ks);
  }
  return ks;
}

type Verified = { ok: true; claims: JWTPayload & Record<string, unknown> } | { ok: false; code: DenyCode; detail: string };

async function verifyToken(token: string, supabaseUrl: string): Promise<Verified> {
  let payload: JWTPayload & Record<string, unknown>;
  try {
    ({ payload } = await jwtVerify(token, keySetFor(supabaseUrl), {
      algorithms: ALGORITHMS,
      issuer: `${supabaseUrl}/auth/v1`,
      audience: "authenticated",
      requiredClaims: ["exp", "sub"],
      clockTolerance: CLOCK_TOLERANCE_S,
    }));
  } catch (e) {
    // Log only the jose error code (safe). Never the token or the error message (it can echo claims).
    const code = typeof (e as { code?: unknown })?.code === "string" ? (e as { code: string }).code : "";
    if (!code || INFRA_CODES.has(code)) return { ok: false, code: "auth_unavailable", detail: code || "jwks_unreachable" };
    return { ok: false, code: "auth_invalid", detail: code };
  }
  // Claim checks jose does not do for us (claims.mjs). The legacy anon/service_role keys are JWTs too.
  if (typeof payload.sub !== "string" || !UUID.test(payload.sub)) return { ok: false, code: "auth_invalid", detail: "bad_sub" };
  if (payload.role !== "authenticated") return { ok: false, code: "auth_invalid", detail: "bad_role_claim" };
  if (payload.is_anonymous === true) return { ok: false, code: "auth_invalid", detail: "anonymous" };
  return { ok: true, claims: payload };
}

// ---------------------------------------------------------------------------------------------
// Profile read as the caller (RLS applies). Port of examples/lib/profile-fetch.mjs.
type ProfileRow = { id: unknown; role: unknown };
type ProfileResult = { ok: true; row: ProfileRow | null } | { ok: false; detail: string };

async function fetchProfile(env: SupabaseEnv, token: string, sub: string): Promise<ProfileResult> {
  const url = `${env.supabaseUrl}/rest/v1/profiles?select=id,role&id=eq.${encodeURIComponent(sub)}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: "GET",
      headers: { apikey: env.publishableKey, Authorization: `Bearer ${token}`, Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(PROFILE_TIMEOUT_MS),
    });
  } catch {
    return { ok: false, detail: "profiles_unreachable" };
  }
  // Any HTTP error (incl. 401/403 from PostgREST or a 42501 grant error) is "cannot decide": fail closed, 503.
  if (!res.ok) return { ok: false, detail: `profiles_http_${res.status}` };
  let rows: unknown;
  try {
    rows = await res.json();
  } catch {
    return { ok: false, detail: "profiles_bad_json" };
  }
  if (!Array.isArray(rows)) return { ok: false, detail: "profiles_not_array" };
  if (rows.length === 0) return { ok: true, row: null };
  if (rows.length > 1) return { ok: false, detail: "profiles_many_rows" }; // impossible with a primary key; refuse anyway
  const row = rows[0];
  if (!row || typeof row !== "object") return { ok: false, detail: "profiles_bad_row" };
  return { ok: true, row: row as ProfileRow };
}

// ---------------------------------------------------------------------------------------------
function deny(req: Request, code: DenyCode, sub?: string, detail?: string): { ok: false; response: Response } {
  // R15: log route, code, sub and a safe detail (jose code or HTTP status). Never the token, header or email.
  let route = "";
  try {
    route = new URL(req.url).pathname;
  } catch {
    /* ignore */
  }
  console.warn(JSON.stringify({ event: "auth_denied", route, code, ...(sub ? { sub } : {}), ...(detail ? { detail } : {}) }));
  const headers: Record<string, string> = {};
  if (STATUS[code] === 401) headers["WWW-Authenticate"] = "Bearer";
  if (STATUS[code] === 503) headers["Retry-After"] = "30";
  return { ok: false, response: error(STATUS[code], code, MESSAGES[code], headers) };
}

/** Steps shared by /api/me and the console gate: env → header → token → profile → known role. */
async function authenticate(req: Request): Promise<AuthResult> {
  const env = readSupabaseEnv();
  if (!env) return deny(req, "auth_unavailable", undefined, "env");

  const m = BEARER.exec(req.headers.get("authorization") ?? "");
  if (!m) return deny(req, "auth_required");
  const token = m[1];

  const v = await verifyToken(token, env.supabaseUrl);
  if (!v.ok) return deny(req, v.code, undefined, v.detail);
  const sub = v.claims.sub as string;

  const p = await fetchProfile(env, token, sub);
  if (!p.ok) return deny(req, "auth_unavailable", sub, p.detail);
  if (!p.row) return deny(req, "no_profile", sub);
  if (p.row.id !== sub) return deny(req, "profile_mismatch", sub); // RLS should make this impossible; do not trust it blindly
  if (!isKnownRole(p.row.role)) return deny(req, "forbidden_role", sub, "unknown_role");

  const email = typeof v.claims.email === "string" && v.claims.email !== "" ? v.claims.email : null;
  const aal = typeof v.claims.aal === "string" ? v.claims.aal : "aal1";
  return { ok: true, user: { id: sub, email, role: p.row.role, aal } };
}

/**
 * For GET /api/me: a verified token and a profiles row with a known role. Any role, any aal.
 * Returns the user (with `aal`, so the browser knows whether to send a console user to TOTP).
 */
export async function requireUser(req: Request): Promise<{ ok: true; user: AuthUser } | { ok: false; response: Response }> {
  return authenticate(req);
}

/**
 * For every console function, called before anything else: requireUser + role in CONSOLE_ROLES + aal2.
 * The role check comes before the aal check, so a `user` gets forbidden_role, not mfa_required.
 */
export async function requireRole(req: Request): Promise<{ ok: true; user: AuthUser } | { ok: false; response: Response }> {
  const r = await authenticate(req);
  if (!r.ok) return r;
  if (!isConsoleRole(r.user.role)) return deny(req, "forbidden_role", r.user.id);
  // Mandatory TOTP for every console role (security D-c, R13). A missing aal claim was mapped to "aal1".
  if (r.user.aal !== "aal2") return deny(req, "mfa_required", r.user.id);
  return r;
}
