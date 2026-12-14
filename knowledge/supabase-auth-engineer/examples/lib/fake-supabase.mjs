// A tiny stand-in for the parts of Supabase the examples need: ES256 signing keys, a public
// JWKS endpoint, and a function that mints access tokens shaped like Supabase's.
// All keys are generated at run time and thrown away. Nothing here is a real key.
import { createServer } from "node:http";
import { generateKeyPair, exportJWK, SignJWT } from "jose";

export async function startFakeSupabase() {
  const state = { keys: [], hits: 0, profiles: new Map(), restMode: "ok", jwksMode: "ok", lastRest: null };
  const PUBLISHABLE_KEY = "sb_publishable_FAKE_for_tests_only";
  async function addKey(kid) {
    const { publicKey, privateKey } = await generateKeyPair("ES256", { extractable: true });
    const jwk = { ...(await exportJWK(publicKey)), kid, alg: "ES256", use: "sig", key_ops: ["verify"] };
    state.keys.push({ kid, privateKey, jwk });
    return { kid, privateKey };
  }
  await addKey("key-2026-a");
  const server = createServer((req, res) => {
    if (req.url === "/auth/v1/.well-known/jwks.json") {
      state.hits++;
      if (state.jwksMode === "500") { res.statusCode = 500; return res.end("{}"); }   // verification infrastructure down
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ keys: state.keys.map((k) => k.jwk) }));
    } else if (req.url.startsWith("/rest/v1/profiles")) {
      // A stand-in for PostgREST + RLS: rows are filtered to the caller's own id (the token's sub),
      // whatever the query asks for. The fake does not verify the token; example 01 does that.
      state.lastRest = { url: req.url, apikey: req.headers.apikey, authorization: req.headers.authorization };
      res.setHeader("content-type", "application/json");
      if (state.restMode === "500") { res.statusCode = 500; return res.end('{"message":"boom"}'); }
      if (state.restMode === "401" || req.headers.apikey !== PUBLISHABLE_KEY || !/^Bearer /.test(req.headers.authorization ?? "")) { res.statusCode = 401; return res.end('{"message":"JWT invalid"}'); }
      let sub = null;
      try { sub = JSON.parse(Buffer.from(req.headers.authorization.split(" ")[1].split(".")[1], "base64url").toString()).sub; } catch {}
      const wanted = new URL(req.url, "http://x").searchParams.get("id")?.replace(/^eq\./, "");
      const rows = [...state.profiles.values()].filter((r) => r.id === sub && (!wanted || r.id === wanted));   // RLS: own row only
      res.end(JSON.stringify(rows));
    } else { res.statusCode = 404; res.end("{}"); }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}`;

  async function mint(overrides = {}, { kid = state.keys[0].kid, privateKey = state.keys[0].privateKey, alg = "ES256" } = {}) {
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      iss: `${url}/auth/v1`, aud: "authenticated", sub: "11111111-1111-4111-8111-111111111111",
      role: "authenticated", email: "cook@example.com", aal: "aal1", session_id: "22222222-2222-4222-8222-222222222222",
      is_anonymous: false, app_metadata: { provider: "email" }, user_metadata: {}, iat: now, exp: now + 3600, ...overrides,
    };
    for (const k of Object.keys(claims)) if (claims[k] === undefined) delete claims[k];   // lets a test drop a claim
    return new SignJWT(claims).setProtectedHeader({ alg, kid, typ: "JWT" }).sign(privateKey);
  }
  return { url, state, publishableKey: PUBLISHABLE_KEY, addKey, mint, close: () => new Promise((r) => server.close(r)) };
}
