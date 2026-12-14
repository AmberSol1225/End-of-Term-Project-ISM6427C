// Verify a Supabase-style access token in a function, with jose and only the public JWKS.
// Source of the method: Supabase "JWTs" guide, "Verifying a JWT from Supabase" (createRemoteJWKSet
// + jwtVerify against <project>/auth/v1/.well-known/jwks.json). We add explicit iss, aud, alg and
// exp checks. The "project" is a local fake; keys are generated here and discarded.
import assert from "node:assert/strict";
import { generateKeyPair, SignJWT, exportSPKI, importJWK, base64url } from "jose";
import { startFakeSupabase } from "./lib/fake-supabase.mjs";
import { createVerifier } from "./lib/verify-token.mjs";

const sb = await startFakeSupabase();
const verify = createVerifier({ supabaseUrl: sb.url, jwksOptions: { cooldownDuration: 0 } });
let n = 0, failed = 0;
async function check(name, tokenPromise, expectCode) {
  const token = await tokenPromise;
  const r = await verify(token);
  const good = expectCode === "ok" ? r.ok === true : r.ok === false && String(r.code).includes(expectCode);
  console.log(`${good ? "pass" : "FAIL"}  ${name} -> ${r.ok ? "accepted" : "rejected (" + r.code + ")"}`);
  n++; if (!good) failed++;
}
const flip = (s) => (s[0] === "A" ? "B" : "A") + s.slice(1);
const now = Math.floor(Date.now() / 1000);

await check("valid ES256 token", sb.mint(), "ok");
{ // tamper with the payload (promote the user) but keep the old signature
  const [h, p, s] = (await sb.mint()).split(".");
  const evil = JSON.parse(Buffer.from(p, "base64url").toString()); evil.sub = "99999999-9999-4999-8999-999999999999"; evil.role = "authenticated";
  await check("payload edited, signature kept", `${h}.${base64url.encode(JSON.stringify(evil))}.${s}`, "SIGNATURE");
}
{ const [h, p, s] = (await sb.mint()).split("."); await check("signature bytes flipped", `${h}.${p}.${flip(s)}`, "SIGNATURE"); }
await check("alg none (unsecured JWT)", (async () => {
  const h = base64url.encode(JSON.stringify({ alg: "none", typ: "JWT" })), p = base64url.encode(JSON.stringify({ iss: `${sb.url}/auth/v1`, aud: "authenticated", sub: "11111111-1111-4111-8111-111111111111", role: "authenticated", exp: now + 600 }));
  return `${h}.${p}.`;
})(), "ALG_NOT_ALLOWED");
await check("HS256 forged with the public key as secret (algorithm confusion)", (async () => {
  const spki = await exportSPKI(await importJWK(sb.state.keys[0].jwk, "ES256"));   // the public key is public, so an attacker has it
  return new SignJWT({ iss: `${sb.url}/auth/v1`, aud: "authenticated", sub: "11111111-1111-4111-8111-111111111111", role: "authenticated" })
    .setProtectedHeader({ alg: "HS256", kid: "key-2026-a" }).setExpirationTime("1h").sign(new TextEncoder().encode(spki));
})(), "ALG_NOT_ALLOWED");
await check("legacy-style service_role token, HS256, no aud", new SignJWT({ iss: "supabase", ref: "abcdefghijklmnopqrst", role: "service_role" }).setProtectedHeader({ alg: "HS256" }).setExpirationTime("10y").sign(new TextEncoder().encode("not-a-real-secret-not-a-real-secret")), "ALG_NOT_ALLOWED");
await check("expired 2 minutes ago", sb.mint({ iat: now - 3720, exp: now - 120 }), "EXPIRED");
await check("expired 2 seconds ago (inside the 5 s skew)", sb.mint({ iat: now - 3602, exp: now - 2 }), "ok");
await check("no exp claim", sb.mint({ exp: undefined }), "ERR_");
await check("not valid yet (nbf in the future)", sb.mint({ nbf: now + 3600 }), "ERR_");
await check("wrong audience (anon)", sb.mint({ aud: "anon" }), "ERR_");
await check("wrong issuer (another project)", sb.mint({ iss: "https://other-project.supabase.co/auth/v1" }), "ERR_");
await check("role claim is not authenticated", sb.mint({ role: "service_role" }), "not an authenticated-role token");
await check("anonymous sign-in user", sb.mint({ is_anonymous: true }), "anonymous user");
await check("subject is not a UUID", sb.mint({ sub: "admin" }), "bad subject");
{ // an attacker's own ES256 key, pretending to be our kid
  const evil = await generateKeyPair("ES256");
  await check("signed by an attacker key with our kid", sb.mint({}, { privateKey: evil.privateKey }), "SIGNATURE");
  await check("signed by an attacker key with an unknown kid", sb.mint({}, { privateKey: evil.privateKey, kid: "evil" }), "ERR_");
}
await check("empty string", "", "malformed");
await check("not a JWT", "hello.world", "malformed");
await check("20 KB of junk", "a".repeat(20_000), "malformed");
{ // key rotation: Supabase adds a standby key, then starts signing with it. We pick it up from the JWKS.
  const k = await sb.addKey("key-2026-b");
  await check("token from a newly rotated-in key (JWKS refetched)", sb.mint({}, k), "ok");
}
{ // default options: one JWKS fetch serves many tokens, and junk kids cannot make us refetch on every request
  const before = sb.state.hits, v2 = createVerifier({ supabaseUrl: sb.url });
  for (let i = 0; i < 5; i++) assert.equal((await v2(await sb.mint())).ok, true);
  for (let i = 0; i < 5; i++) assert.equal((await v2(await sb.mint({}, { kid: "junk-" + i, privateKey: (await generateKeyPair("ES256")).privateKey }))).ok, false);
  console.log(`default verifier: 10 tokens (5 good, 5 with junk kids) caused ${sb.state.hits - before} JWKS fetch(es)`);
  assert.ok(sb.state.hits - before <= 2);
}
await sb.close();
assert.equal(failed, 0, `${failed} of ${n} cases failed`);
console.log(`OK 01-verify-access-token (${n} cases)`);
