// The role gate every console function calls first (requireRole in netlify/lib/auth.ts).
// Token verification is example 01. The profile lookup is plain fetch to a fake PostgREST that
// returns only the caller's own row (what RLS does for real; proven in example 03).
import assert from "node:assert/strict";
import { startFakeSupabase } from "./lib/fake-supabase.mjs";
import { createRemoteJWKSet } from "jose";
import { createVerifier } from "./lib/verify-token.mjs";
import { requireRole, decideRole, CONSOLE_ROLES } from "./lib/role-gate.mjs";
import { createProfileFetcher } from "./lib/profile-fetch.mjs";

const sb = await startFakeSupabase();
const verify = createVerifier({ supabaseUrl: sb.url });
const SUB = "11111111-1111-4111-8111-111111111111";
const db = sb.state.profiles;                                           // the profiles table, as RLS would show it
db.set(SUB, { id: SUB, role: "super_admin" });
const realFetch = createProfileFetcher({ supabaseUrl: sb.url, publishableKey: sb.publishableKey, timeoutMs: 300 });
const seen = [];                                                        // what the lookup was asked
const fetchProfile = async (token, sub) => { seen.push({ token, sub }); return realFetch(token, sub); };
const deps = { verify, fetchProfile, timeoutMs: 400 };
const req = (auth) => new Request("https://app.example/api/agents", { headers: auth ? { authorization: auth } : {} });

let n = 0, failed = 0;
async function check(name, auth, want, { allowed = CONSOLE_ROLES, d = deps } = {}) {
  const r = await requireRole(req(auth), allowed, d);
  const got = r.ok ? "200" : `${r.status} ${r.code}`;
  const good = got === want;
  console.log(`${good ? "pass" : "FAIL"}  ${name} -> ${got}${good ? "" : "  (wanted " + want + ")"}`);
  n++; if (!good) failed++;
  return r;
}
const bearer = async (o, k) => "Bearer " + (await sb.mint({ aal: "aal2", ...o }, k));   // console roles need aal2; tests below lower it on purpose

await check("no Authorization header", null, "401 auth_required");
await check("Basic scheme", "Basic dXNlcjpwYXNz", "401 auth_required");
await check("Bearer with a short junk token", "Bearer abc", "401 auth_required");
await check("Bearer with a well-shaped but unsigned token", "Bearer aaaaaaaaaa.bbbbbbbbbb.cccccccccc", "401 auth_invalid");
const ok = await check("super_admin with a valid token", await bearer(), "200");
assert.deepEqual(ok.user, { id: SUB, email: "cook@example.com", role: "super_admin" });
db.set(SUB, { id: SUB, role: "admin" });
await check("admin with a valid token", await bearer(), "200");
db.set(SUB, { id: SUB, role: "user" });
await check("plain user", await bearer(), "403 forbidden_role");
db.delete(SUB);
await check("signed in, but no profile row", await bearer(), "403 no_profile");
db.set(SUB, { id: SUB, role: "super_admin" });
await check("expired token for a super_admin", await bearer({ iat: Math.floor(Date.now() / 1000) - 7300, exp: Math.floor(Date.now() / 1000) - 3700 }), "401 auth_invalid");
await check("token for another project", await bearer({ iss: "https://other.supabase.co/auth/v1" }), "401 auth_invalid");

// MFA step-up (security-supabase-auth R13, D-c): console roles need aal2, checked after the role.
await check("admin with aal1 (no TOTP yet)", await bearer({ aal: "aal1" }), "403 mfa_required");
db.set(SUB, { id: SUB, role: "super_admin" });
await check("super_admin with aal1", await bearer({ aal: "aal1" }), "403 mfa_required");
await check("super_admin, aal claim missing", await bearer({ aal: undefined }), "403 mfa_required");
await check("super_admin with aal2", await bearer({ aal: "aal2" }), "200");
db.set(SUB, { id: SUB, role: "admin" });
await check("admin with aal2", await bearer({ aal: "aal2" }), "200");
db.set(SUB, { id: SUB, role: "user" });
await check("plain user with aal1: the role check comes first", await bearer({ aal: "aal1" }), "403 forbidden_role");
db.delete(SUB);
await check("no profile with aal1: no_profile comes first", await bearer({ aal: "aal1" }), "403 no_profile");
db.set(SUB, { id: SUB, role: "user" });

// The role is NOT taken from the token: a user who edits their own user_metadata gains nothing.
db.set(SUB, { id: SUB, role: "user" });
await check("user_metadata.role = super_admin, profile says user", await bearer({ user_metadata: { role: "super_admin" } }), "403 forbidden_role");
await check("app_metadata.role = super_admin, profile says user", await bearer({ app_metadata: { role: "super_admin", provider: "email" } }), "403 forbidden_role");
await check("top-level role claim = super_admin", await bearer({ role: "super_admin" }), "401 auth_invalid");

// What goes over the wire to Supabase REST: the publishable key and the user's own token.
{
  db.set(SUB, { id: SUB, role: "super_admin" });
  const token = await sb.mint({ aal: "aal2" });
  await requireRole(req("Bearer " + token), CONSOLE_ROLES, deps);
  const w = sb.state.lastRest;
  assert.equal(w.apikey, sb.publishableKey);
  assert.equal(w.authorization, "Bearer " + token);
  assert.ok(w.url.startsWith(`/rest/v1/profiles?select=id,role&id=eq.${SUB}`));
  assert.ok(!/service_role|sb_secret_/.test(JSON.stringify(w)));
  console.log("pass  profiles lookup sends apikey = publishable key and Authorization = the user's token");
  n++;
}
// Fail closed when Supabase REST misbehaves (ADR 0010: any Supabase error is 503).
for (const mode of ["500", "401"]) {
  sb.state.restMode = mode;
  await check(`Supabase REST answers HTTP ${mode}`, await bearer(), "503 auth_unavailable");
}
sb.state.restMode = "ok";
await check("Supabase REST unreachable", await bearer(), "503 auth_unavailable", { d: { ...deps, fetchProfile: createProfileFetcher({ supabaseUrl: "http://127.0.0.1:9", publishableKey: sb.publishableKey, timeoutMs: 300 }) } });
try { createProfileFetcher({ supabaseUrl: sb.url, publishableKey: "sb_secret_FAKE" }); assert.fail("a secret key must be refused"); } catch (e) { assert.match(e.message, /publishable/); console.log("pass  the lookup refuses to be built with a secret key"); n++; }

// Fail closed when token verification itself is unavailable (JWKS): 503, not 401, and never a pass.
db.set(SUB, { id: SUB, role: "super_admin" });
{
  const good = await bearer();
  sb.state.jwksMode = "500";
  await check("JWKS endpoint answers HTTP 500 (cold cache)", good, "503 auth_unavailable", { d: { ...deps, verify: createVerifier({ supabaseUrl: sb.url }) } });
  sb.state.jwksMode = "ok";
  await check("JWKS endpoint unreachable", good, "503 auth_unavailable", { d: { ...deps, verify: createVerifier({ supabaseUrl: sb.url, keyResolver: createRemoteJWKSet(new URL("http://127.0.0.1:9/auth/v1/.well-known/jwks.json"), { timeoutDuration: 300 }) }) } });
  await check("JWKS back up: same token verifies again", good, "200", { d: { ...deps, verify: createVerifier({ supabaseUrl: sb.url }) } });
}

// Fail closed when the database misbehaves.
db.set(SUB, { id: SUB, role: "super_admin" });
await check("profile lookup throws", await bearer(), "503 auth_unavailable", { d: { ...deps, fetchProfile: async () => { throw new Error("connection refused"); } } });
await check("profile lookup hangs past the timeout", await bearer(), "503 auth_unavailable", { d: { ...deps, fetchProfile: () => new Promise(() => {}) } });
await check("RLS broken: lookup returns someone else's row", await bearer(), "403 profile_mismatch", { d: { ...deps, fetchProfile: async () => ({ id: "99999999-9999-4999-8999-999999999999", role: "super_admin" }) } });
await check("role value outside the known set", await bearer(), "403 forbidden_role", { d: { ...deps, fetchProfile: async () => ({ id: SUB, role: "owner" }) } });
await check("role is null", await bearer(), "403 forbidden_role", { d: { ...deps, fetchProfile: async () => ({ id: SUB, role: null }) } });

// One place decides who may enter: change the list, change the answer.
db.set(SUB, { id: SUB, role: "admin" });
await check("admin when only super_admin is allowed", await bearer(), "403 forbidden_role", { allowed: ["super_admin"] });

// Demotion is immediate, because the role is read on every request and not cached in the token.
{
  const token = await bearer();
  db.set(SUB, { id: SUB, role: "super_admin" });
  assert.equal((await requireRole(req(token), CONSOLE_ROLES, deps)).ok, true);
  db.set(SUB, { id: SUB, role: "user" });
  const r = await requireRole(req(token), CONSOLE_ROLES, deps);       // same token, one second later
  console.log(`${r.ok ? "FAIL" : "pass"}  same token after the lead demotes the user -> ${r.ok ? "200" : r.status + " " + r.code}`);
  n++; if (r.ok) failed++;
}
// The lookup always carries the caller's own token and the verified sub, never anything from the body.
assert.ok(seen.length > 0 && seen.every((s) => s.token.split(".").length === 3 && s.sub === SUB));
// Pure function, no network: decideRole(claims, profile, allowed).
assert.equal(decideRole({ sub: SUB, aal: "aal2" }, { id: SUB, role: "super_admin" }, ["super_admin"]).ok, true);
assert.equal(decideRole({ sub: SUB, aal: "aal1" }, { id: SUB, role: "super_admin" }).code, "mfa_required");
assert.equal(decideRole({ sub: SUB }, { id: SUB, role: "user" }).ok, false);
await sb.close();
assert.equal(failed, 0, `${failed} of ${n} cases failed`);
console.log(`OK 02-role-gate (${n} cases + pure decideRole checks)`);
