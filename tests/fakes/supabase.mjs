// Fake Supabase for end-to-end tests: Auth (GoTrue subset), JWKS, and PostgREST `profiles`.
// Only what netlify/lib/auth.ts and public/js/auth.js (supabase-js 2.120) call. No real Supabase is ever used.
//
// Tokens are real ES256 JWTs signed with a key generated at start-up (jose), so the functions verify them
// exactly as they would verify Supabase's: iss = <url>/auth/v1, aud = authenticated, role = authenticated.
//
// Test controls (in-process, not HTTP): mint(), setProfile(), fault.*, requests.
import { SignJWT, generateKeyPair, exportJWK, importJWK } from "jose";
import { randomBytes, randomUUID } from "node:crypto";
import { listen, parseJson, sendJson, sleep } from "./util.mjs";

export const PASSWORD = "correct-horse-battery-staple"; // test-only password for every fake account
export const TOTP_CODE = "123456"; // the only code the fake accepts

/** Fixture accounts. `role: null` means "signed in but no row in public.profiles". */
export const USERS = {
  superAal2: { id: "00000000-0000-4000-8000-0000000000a2", email: "lead@example.test", role: "super_admin", factor: true },
  superAal1: { id: "00000000-0000-4000-8000-0000000000a1", email: "lead-aal1@example.test", role: "super_admin", factor: true },
  superEnrol: { id: "00000000-0000-4000-8000-0000000000e1", email: "lead-new@example.test", role: "super_admin", factor: false },
  admin: { id: "00000000-0000-4000-8000-0000000000ad", email: "admin@example.test", role: "admin", factor: false },
  user: { id: "00000000-0000-4000-8000-0000000000b1", email: "cook@example.test", role: "user", factor: false },
  noProfile: { id: "00000000-0000-4000-8000-0000000000c0", email: "ghost@example.test", role: null, factor: false },
};

export async function startSupabase() {
  const kid = "e2e-key-1";
  const { publicKey, privateKey } = await generateKeyPair("ES256", { extractable: true });
  const jwk = { ...(await exportJWK(publicKey)), kid, alg: "ES256", use: "sig" };
  const other = await generateKeyPair("ES256", { extractable: true }); // a key the functions must NOT trust
  const publishableKey = "sb_publishable_test" + randomBytes(12).toString("hex");

  const profiles = new Map(Object.values(USERS).filter((u) => u.role).map((u) => [u.id, u.role]));
  const factors = new Map(Object.values(USERS).map((u) => [u.id, u.factor ? [{ id: `f-${u.id.slice(-4)}`, factor_type: "totp", status: "verified" }] : []]));
  const refreshTokens = new Map(); // refresh token -> { userId, aal }
  const codes = new Map(); // PKCE code -> userId
  const requests = [];
  const fault = { jwks: null, profiles: null, profilesDelayMs: 0, auth: null };
  let googleUser = USERS.user;
  let origin = "";

  const userById = (id) => Object.values(USERS).find((u) => u.id === id);
  const issuer = () => `${origin}/auth/v1`;

  /**
   * Mint an access token. Options let tests build every bad token: expired, wrong issuer/audience,
   * alg none, HS256 forged with the public key, signed with another key, anonymous, wrong role claim.
   */
  async function mint(opts = {}) {
    const u = opts.user ?? USERS.superAal2;
    const now = Math.floor(Date.now() / 1000);
    const payload = {
      iss: opts.iss ?? issuer(),
      aud: opts.aud ?? "authenticated",
      sub: opts.sub ?? u.id,
      email: u.email,
      role: opts.roleClaim ?? "authenticated",
      aal: opts.aal ?? "aal2",
      amr: [{ method: "password", timestamp: now }],
      session_id: randomUUID(),
      is_anonymous: opts.anonymous ?? false,
      iat: now,
      exp: opts.exp ?? now + 3600,
      ...(opts.userMetadata ? { user_metadata: opts.userMetadata } : {}),
      ...(opts.appMetadata ? { app_metadata: opts.appMetadata } : {}),
      ...(opts.extra ?? {}),
    };
    if (opts.omit) for (const k of opts.omit) delete payload[k];
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
    if (opts.alg === "none") return `${b64({ alg: "none", typ: "JWT" })}.${b64(payload)}.`;
    if (opts.alg === "HS256") {
      // Classic key-confusion attack: HMAC-sign with the public JWK text as the secret.
      return new SignJWT(payload).setProtectedHeader({ alg: "HS256", kid, typ: "JWT" }).sign(new TextEncoder().encode(JSON.stringify(jwk)));
    }
    const key = opts.wrongKey ? other.privateKey : privateKey;
    return new SignJWT(payload).setProtectedHeader({ alg: "ES256", kid: opts.kid ?? kid, typ: "JWT" }).sign(key);
  }

  async function verify(authHeader) {
    const m = /^Bearer (.+)$/.exec(authHeader ?? "");
    if (!m) return null;
    try {
      const { jwtVerify } = await import("jose");
      const { payload } = await jwtVerify(m[1], await importJWK(jwk, "ES256"), { issuer: issuer(), audience: "authenticated" });
      return payload;
    } catch {
      return null;
    }
  }

  const userObject = (u) => ({
    id: u.id,
    aud: "authenticated",
    role: "authenticated",
    email: u.email,
    email_confirmed_at: "2026-12-01T00:00:00Z",
    app_metadata: { provider: "email", providers: ["email"] },
    user_metadata: {},
    factors: factors.get(u.id) ?? [],
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
  });

  async function session(u, aal) {
    const access = await mint({ user: u, aal });
    const refresh = randomBytes(9).toString("hex");
    refreshTokens.set(refresh, { userId: u.id, aal });
    return {
      access_token: access,
      token_type: "bearer",
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      refresh_token: refresh,
      user: userObject(u),
    };
  }

  const cors = {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "*",
    "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
    "access-control-expose-headers": "*",
  };
  const j = (res, status, body) => sendJson(res, status, body, cors);
  const authError = (res, status, code, msg) => j(res, status, { code: status, error_code: code, msg });

  const srv = await listen(async (req, res, url, body) => {
    const path = url.pathname;
    requests.push({ method: req.method, path, query: url.search, hasAuth: !!req.headers.authorization, apikey: req.headers.apikey ?? null });
    if (req.method === "OPTIONS") {
      res.writeHead(204, cors);
      return res.end();
    }
    const data = parseJson(body) ?? {};

    // ---------- JWKS ----------
    if (path === "/auth/v1/.well-known/jwks.json") {
      if (fault.jwks === "hang") await sleep(10_000);
      if (typeof fault.jwks === "number") return j(res, fault.jwks, { message: "jwks fault" });
      return j(res, 200, { keys: [jwk] });
    }

    // ---------- PostgREST: public.profiles (RLS: a caller sees only their own row) ----------
    if (path === "/rest/v1/profiles") {
      if (fault.profilesDelayMs) await sleep(fault.profilesDelayMs);
      if (typeof fault.profiles === "number") return j(res, fault.profiles, { message: "profiles fault" });
      if (!(req.headers.apikey ?? "").startsWith("sb_publishable_")) return j(res, 401, { message: "No API key found in request" });
      const claims = await verify(req.headers.authorization);
      if (!claims) return j(res, 401, { message: "JWT invalid" });
      const wanted = /^eq\.(.+)$/.exec(url.searchParams.get("id") ?? "")?.[1];
      if (fault.profiles === "many") return j(res, 200, [{ id: claims.sub, role: "user" }, { id: claims.sub, role: "super_admin" }]);
      if (fault.profiles === "mismatch") return j(res, 200, [{ id: USERS.admin.id, role: "super_admin" }]);
      if (fault.profiles === "notarray") return j(res, 200, { id: claims.sub, role: "super_admin" });
      if (wanted !== claims.sub || !profiles.has(wanted)) return j(res, 200, []);
      return j(res, 200, [{ id: wanted, role: profiles.get(wanted) }]);
    }

    // ---------- GoTrue ----------
    if (!path.startsWith("/auth/v1/")) return j(res, 404, { message: "not found" });
    const route = path.slice("/auth/v1".length);
    if (fault.auth) return authError(res, fault.auth, "unexpected_failure", "auth fault");

    if (route === "/token") {
      const grant = url.searchParams.get("grant_type");
      if (grant === "password") {
        const u = Object.values(USERS).find((x) => x.email === String(data.email ?? "").toLowerCase());
        if (!u || data.password !== PASSWORD) return authError(res, 400, "invalid_credentials", "Invalid login credentials");
        return j(res, 200, await session(u, "aal1")); // TOTP step-up makes it aal2
      }
      if (grant === "refresh_token") {
        const r = refreshTokens.get(data.refresh_token);
        if (!r) return authError(res, 400, "refresh_token_not_found", "Invalid Refresh Token");
        refreshTokens.delete(data.refresh_token);
        return j(res, 200, await session(userById(r.userId), r.aal));
      }
      if (grant === "pkce") {
        const uid = codes.get(data.auth_code);
        if (!uid) return authError(res, 400, "validation_failed", "invalid flow state");
        codes.delete(data.auth_code);
        return j(res, 200, await session(userById(uid), "aal1"));
      }
      return authError(res, 400, "validation_failed", "unsupported grant_type");
    }
    if (route === "/authorize") {
      // Google sign-in: pretend Google said yes and send the browser back with a PKCE code.
      const code = randomBytes(12).toString("hex");
      codes.set(code, googleUser.id);
      const back = new URL(url.searchParams.get("redirect_to") ?? "/");
      back.searchParams.set("code", code);
      res.writeHead(302, { location: back.toString() });
      return res.end();
    }
    if (route === "/signup") return j(res, 200, { id: randomUUID(), aud: "authenticated", role: "", email: data.email, identities: [] });
    if (route === "/recover" || route === "/otp" || route === "/resend") return j(res, 200, {});
    if (route === "/verify") return authError(res, 400, "otp_expired", "Email link is invalid or has expired");
    if (route === "/logout") {
      res.writeHead(204, cors);
      return res.end();
    }

    // Everything below needs a valid access token.
    const claims = await verify(req.headers.authorization);
    if (!claims) return authError(res, 401, "bad_jwt", "invalid JWT");
    const u = userById(claims.sub);
    if (!u) return authError(res, 401, "user_not_found", "User not found");

    if (route === "/user") {
      if (req.method === "PUT") return j(res, 200, userObject(u));
      return j(res, 200, userObject(u));
    }
    if (route === "/factors" && req.method === "POST") {
      const id = randomUUID();
      factors.set(u.id, [...(factors.get(u.id) ?? []), { id, factor_type: "totp", status: "unverified" }]);
      const secret = "JBSWY3DPEHPK3PXP";
      return j(res, 200, {
        id,
        type: "totp",
        friendly_name: data.friendly_name ?? "",
        totp: { qr_code: `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>`, secret, uri: `otpauth://totp/SoFlo%20Plates:${u.email}?secret=${secret}` },
      });
    }
    let m = /^\/factors\/([^/]+)(?:\/(challenge|verify))?$/.exec(route);
    if (m) {
      const [, fid, action] = m;
      const mine = factors.get(u.id) ?? [];
      const f = mine.find((x) => x.id === fid);
      if (!f) return authError(res, 404, "mfa_factor_not_found", "MFA factor not found");
      if (req.method === "DELETE") {
        factors.set(u.id, mine.filter((x) => x.id !== fid));
        return j(res, 200, { id: fid });
      }
      if (action === "challenge") return j(res, 200, { id: `ch-${fid}`, type: "totp", expires_at: Math.floor(Date.now() / 1000) + 300 });
      if (action === "verify") {
        if (data.code !== TOTP_CODE) return authError(res, 400, "mfa_verification_failed", "Invalid TOTP code entered");
        f.status = "verified";
        return j(res, 200, await session(u, "aal2"));
      }
    }
    return j(res, 404, { message: `fake supabase: no route ${req.method} ${route}` });
  });
  origin = srv.url;

  return {
    url: srv.url,
    publishableKey,
    jwk,
    requests,
    fault,
    mint,
    userObject,
    session,
    setProfile(id, role) {
      if (role === null) profiles.delete(id);
      else profiles.set(id, role);
    },
    getProfile: (id) => profiles.get(id) ?? null,
    setGoogleUser(u) {
      googleUser = u;
    },
    resetFaults() {
      fault.jwks = null;
      fault.profiles = null;
      fault.profilesDelayMs = 0;
      fault.auth = null;
    },
    close: srv.close,
  };
}
