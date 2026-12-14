// Unit tests for netlify/lib/auth.ts (requireUser, requireRole, readSupabaseEnv) and the two
// functions built on it, /api/me and /api/config. Supabase is mocked: tokens are signed with
// throw-away keys generated here, and global fetch is replaced by a fake that serves the JWKS
// and /rest/v1/profiles. No real key, no network. Cases follow docs/security-supabase-auth.md
// §5 (S1–S19) and knowledge/supabase-auth-engineer/examples/02-role-gate.mjs.
//
// CI's secret scan greps the repo for secret-key and JWT-shaped strings, so such values are
// assembled at run time below and never appear literally in this file.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SignJWT, exportJWK, generateKeyPair, type CryptoKey, type JWK } from "jose";
import { readSupabaseEnv, requireRole, requireUser } from "../../netlify/lib/auth";
import meHandler from "../../netlify/functions/me.mts";
import configHandler from "../../netlify/functions/config.mts";

const PUBLISHABLE = "sb_publishable_FAKE_for_tests_only";
const SECRET_LIKE = ["sb", "secret", "FAKEFAKEFAKEFAKE"].join("_");
const SERVICE_ROLE = ["service", "role"].join("_");
const SUB = "11111111-1111-4111-8111-111111111111";
const OTHER = "99999999-9999-4999-8999-999999999999";

type Keys = { kid: string; privateKey: CryptoKey; jwk: JWK };
let es: Keys;
let rs: Keys;
let attacker: Keys;

async function makeKeys(alg: "ES256" | "RS256", kid: string): Promise<Keys> {
  const { publicKey, privateKey } = await generateKeyPair(alg, { extractable: true });
  return { kid, privateKey, jwk: { ...(await exportJWK(publicKey)), kid, alg, use: "sig" } };
}

beforeAll(async () => {
  es = await makeKeys("ES256", "test-es-1");
  rs = await makeKeys("RS256", "test-rs-1");
  attacker = await makeKeys("ES256", "test-es-1"); // same kid as ours, different key
});

// ---- fake Supabase (JWKS + PostgREST profiles) behind a stubbed global fetch ----------------
type Mode = "ok" | "500" | "401" | "403" | "throw" | "hang" | "badjson" | "object" | "two";
type Call = { url: string; headers: Headers; redirect?: string };
let BASE = "";
let state: { jwks: Mode; rest: Mode; rows: Array<Record<string, unknown>>; calls: Call[] };

function randomRef(): string {
  const a = "abcdefghijklmnopqrstuvwxyz0123456789";
  return Array.from({ length: 20 }, () => a[Math.floor(Math.random() * a.length)]).join("");
}

function hang(signal?: AbortSignal | null): Promise<Response> {
  return new Promise((_, reject) => {
    signal?.addEventListener("abort", () => reject(signal.reason));
  });
}

const fakeFetch = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
  const url = String(input);
  state.calls.push({ url, headers: new Headers(init.headers), redirect: init.redirect });
  if (url === `${BASE}/auth/v1/.well-known/jwks.json`) {
    if (state.jwks === "throw") throw new TypeError("fetch failed");
    if (state.jwks === "hang") return hang(init.signal);
    if (state.jwks === "500") return new Response("{}", { status: 500 });
    if (state.jwks === "badjson") return new Response("not json", { status: 200 });
    return Response.json({ keys: [es.jwk, rs.jwk] });
  }
  if (url.startsWith(`${BASE}/rest/v1/profiles?`)) {
    const m = state.rest;
    if (m === "throw") throw new TypeError("fetch failed");
    if (m === "hang") return hang(init.signal);
    if (m === "500" || m === "401" || m === "403") {
      return Response.json({ code: "42501", message: "permission denied" }, { status: Number(m) });
    }
    if (m === "badjson") return new Response("<html>", { status: 200 });
    if (m === "object") return Response.json({ id: SUB, role: "super_admin" });
    if (m === "two") return Response.json([{ id: SUB, role: "super_admin" }, { id: SUB, role: "user" }]);
    return Response.json(state.rows);
  }
  return new Response("not found", { status: 404 });
});

function setRole(role: unknown, id: string = SUB) {
  state.rows = [{ id, role }];
}

async function mint(
  overrides: Record<string, unknown> = {},
  { key = es, alg = "ES256" as string, kid }: { key?: Keys; alg?: string; kid?: string } = {},
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const claims: Record<string, unknown> = {
    iss: `${BASE}/auth/v1`,
    aud: "authenticated",
    sub: SUB,
    role: "authenticated",
    email: "cook@example.com",
    aal: "aal2",
    session_id: "22222222-2222-4222-8222-222222222222",
    is_anonymous: false,
    app_metadata: { provider: "email" },
    user_metadata: {},
    iat: now,
    exp: now + 3600,
    ...overrides,
  };
  for (const k of Object.keys(claims)) if (claims[k] === undefined) delete claims[k];
  return new SignJWT(claims).setProtectedHeader({ alg, kid: kid ?? key.kid, typ: "JWT" }).sign(key.privateKey);
}

const b64url = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");

function req(token?: string, init: { headers?: Record<string, string>; path?: string } = {}): Request {
  const headers = new Headers(init.headers ?? {});
  if (token !== undefined) headers.set("authorization", `Bearer ${token}`);
  return new Request(`https://site.example${init.path ?? "/api/agents"}`, { headers });
}

async function codeOf(result: Awaited<ReturnType<typeof requireRole>>): Promise<[number, string]> {
  if (result.ok) return [200, "ok"];
  const body = (await result.response.clone().json()) as { code: string };
  return [result.response.status, body.code];
}

let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  BASE = `https://${randomRef()}.supabase.co`; // fresh project URL per test, so the JWKS cache is fresh too
  state = { jwks: "ok", rest: "ok", rows: [], calls: [] };
  setRole("super_admin");
  vi.stubEnv("SUPABASE_URL", BASE);
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", PUBLISHABLE);
  vi.stubGlobal("fetch", fakeFetch);
  fakeFetch.mockClear();
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  warn.mockRestore();
});

// ---------------------------------------------------------------------------------------------
describe("S1 header shape → 401 auth_required", () => {
  it("no Authorization header", async () => {
    expect(await codeOf(await requireRole(req()))).toEqual([401, "auth_required"]);
  });
  it("Basic scheme", async () => {
    const r = new Request("https://site.example/api/agents", { headers: { authorization: "Basic dXNlcjpwYXNzd29yZA==" } });
    expect(await codeOf(await requireRole(r))).toEqual([401, "auth_required"]);
  });
  it("bearer in lower case, extra spaces, or a short junk token", async () => {
    const t = await mint();
    for (const h of [`bearer ${t}`, `Bearer  ${t}`, "Bearer abc", `Bearer ${t} extra`]) {
      const r = new Request("https://site.example/api/agents", { headers: { authorization: h } });
      expect(await codeOf(await requireRole(r))).toEqual([401, "auth_required"]);
    }
  });
  it("token only in a cookie or in the query string is ignored", async () => {
    const t = await mint();
    const r1 = new Request("https://site.example/api/agents", { headers: { cookie: `sb=${t}` } });
    const r2 = new Request(`https://site.example/api/agents?access_token=${t}`);
    expect(await codeOf(await requireRole(r1))).toEqual([401, "auth_required"]);
    expect(await codeOf(await requireRole(r2))).toEqual([401, "auth_required"]);
  });
  it("token longer than 4096 characters", async () => {
    expect(await codeOf(await requireRole(req("a.b." + "c".repeat(5000))))).toEqual([401, "auth_required"]);
  });
  it("401 carries WWW-Authenticate: Bearer and makes no Supabase call", async () => {
    const r = await requireRole(req());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.response.headers.get("www-authenticate")).toBe("Bearer");
    expect(fakeFetch).not.toHaveBeenCalled();
  });
});

describe("S2 signature and algorithm → 401 auth_invalid", () => {
  it("signed by an attacker key that reuses our kid", async () => {
    const t = await mint({}, { key: attacker });
    expect(await codeOf(await requireRole(req(t)))).toEqual([401, "auth_invalid"]);
  });
  it("signed by an unknown kid", async () => {
    const t = await mint({}, { key: attacker, kid: "unknown-kid" });
    expect(await codeOf(await requireRole(req(t)))).toEqual([401, "auth_invalid"]);
  });
  it("payload edited after signing", async () => {
    const t = await mint();
    const [h, , s] = t.split(".");
    const forged = [h, b64url({ iss: `${BASE}/auth/v1`, aud: "authenticated", sub: OTHER, role: "authenticated", aal: "aal2", exp: 9999999999 }), s].join(".");
    expect(await codeOf(await requireRole(req(forged)))).toEqual([401, "auth_invalid"]);
  });
  it("alg none (unsecured JWT)", async () => {
    const now = Math.floor(Date.now() / 1000);
    const t = [b64url({ alg: "none", typ: "JWT" }), b64url({ iss: `${BASE}/auth/v1`, aud: "authenticated", sub: SUB, role: "authenticated", aal: "aal2", exp: now + 3600 }), ""].join(".");
    expect(await codeOf(await requireRole(req(t)))).toEqual([401, "auth_invalid"]);
    expect(state.calls.some((c) => c.url.includes("/rest/v1/"))).toBe(false);
  });
  it("HS256 forged with the public key as the secret (algorithm confusion)", async () => {
    const now = Math.floor(Date.now() / 1000);
    const secret = new TextEncoder().encode(JSON.stringify(es.jwk));
    const t = await new SignJWT({ iss: `${BASE}/auth/v1`, aud: "authenticated", sub: SUB, role: "authenticated", aal: "aal2", exp: now + 3600 })
      .setProtectedHeader({ alg: "HS256", kid: es.kid })
      .sign(secret);
    expect(await codeOf(await requireRole(req(t)))).toEqual([401, "auth_invalid"]);
    // Refused by OUR algorithm allow-list, not only because the key set has no symmetric key.
    expect(warn.mock.calls.map((c) => c.join(" ")).join("\n")).toContain("ERR_JOSE_ALG_NOT_ALLOWED");
  });
  it("RS256 from the project key set is accepted", async () => {
    const t = await mint({}, { key: rs, alg: "RS256" });
    expect(await codeOf(await requireRole(req(t)))).toEqual([200, "ok"]);
  });
});

describe("S3 expiry", () => {
  it("expired 60 s ago → 401 auth_invalid", async () => {
    const now = Math.floor(Date.now() / 1000);
    const t = await mint({ iat: now - 3600, exp: now - 60 });
    expect(await codeOf(await requireRole(req(t)))).toEqual([401, "auth_invalid"]);
  });
  it("expired 2 s ago (inside the 5 s clock tolerance) → accepted", async () => {
    const now = Math.floor(Date.now() / 1000);
    const t = await mint({ iat: now - 3600, exp: now - 2 });
    expect(await codeOf(await requireRole(req(t)))).toEqual([200, "ok"]);
  });
  it("no exp claim → 401 auth_invalid", async () => {
    const t = await mint({ exp: undefined });
    expect(await codeOf(await requireRole(req(t)))).toEqual([401, "auth_invalid"]);
  });
  it("nbf in the future → 401 auth_invalid", async () => {
    const t = await mint({ nbf: Math.floor(Date.now() / 1000) + 600 });
    expect(await codeOf(await requireRole(req(t)))).toEqual([401, "auth_invalid"]);
  });
});

describe("S4 claims → 401 auth_invalid", () => {
  const cases: Array<[string, Record<string, unknown>]> = [
    ["wrong issuer (another project)", { iss: "https://bbbbbbbbbbbbbbbbbbbb.supabase.co/auth/v1" }],
    ["audience anon", { aud: "anon" }],
    ["no audience", { aud: undefined }],
    ["role claim anon", { role: "anon" }],
    ["role claim is the legacy server role", { role: SERVICE_ROLE }],
    ["top-level role claim super_admin", { role: "super_admin" }],
    ["anonymous sign-in user", { is_anonymous: true }],
    ["subject is not a UUID", { sub: "admin" }],
    ["no subject", { sub: undefined }],
  ];
  for (const [name, overrides] of cases) {
    it(name, async () => {
      const t = await mint(overrides);
      expect(await codeOf(await requireRole(req(t)))).toEqual([401, "auth_invalid"]);
      expect(await codeOf(await requireUser(req(t)))).toEqual([401, "auth_invalid"]);
      expect(state.calls.some((c) => c.url.includes("/rest/v1/"))).toBe(false);
    });
  }
});

describe("roles and profiles (S5–S11, S14)", () => {
  it("S8 super_admin with aal2 → allowed, user built from verified claims + profile", async () => {
    const t = await mint();
    const r = await requireRole(req(t));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.user).toEqual({ id: SUB, email: "cook@example.com", role: "super_admin", aal: "aal2" });
  });
  it("S5 plain user with aal2 → 403 forbidden_role", async () => {
    setRole("user");
    expect(await codeOf(await requireRole(req(await mint())))).toEqual([403, "forbidden_role"]);
  });
  it("admin with aal2 → 403 forbidden_role (only super_admin may use the console, lead 2026-12-14)", async () => {
    setRole("admin");
    expect(await codeOf(await requireRole(req(await mint())))).toEqual([403, "forbidden_role"]);
  });
  it("S6 signed in, no profile row → 403 no_profile", async () => {
    state.rows = [];
    expect(await codeOf(await requireRole(req(await mint())))).toEqual([403, "no_profile"]);
    expect(await codeOf(await requireUser(req(await mint())))).toEqual([403, "no_profile"]);
  });
  it("S7 RLS broken: lookup returns another user's row → 403 profile_mismatch", async () => {
    setRole("super_admin", OTHER);
    expect(await codeOf(await requireRole(req(await mint())))).toEqual([403, "profile_mismatch"]);
    expect(await codeOf(await requireUser(req(await mint())))).toEqual([403, "profile_mismatch"]);
  });
  it("S9 demotion applies on the next request with the same token", async () => {
    const t = await mint();
    expect(await codeOf(await requireRole(req(t)))).toEqual([200, "ok"]);
    setRole("user");
    expect(await codeOf(await requireRole(req(t)))).toEqual([403, "forbidden_role"]);
  });
  it("S10 a role in the body or an X-Role header changes nothing", async () => {
    setRole("user");
    const t = await mint();
    const r = new Request("https://site.example/api/proposals/x/approve", {
      method: "POST",
      headers: { authorization: `Bearer ${t}`, "x-role": "super_admin", "content-type": "application/json" },
      body: JSON.stringify({ role: "super_admin" }),
    });
    expect(await codeOf(await requireRole(r))).toEqual([403, "forbidden_role"]);
  });
  it("S11 user_metadata.role / app_metadata.role = super_admin, profile says user → 403 forbidden_role", async () => {
    setRole("user");
    const t1 = await mint({ user_metadata: { role: "super_admin" } });
    const t2 = await mint({ app_metadata: { provider: "email", role: "super_admin" } });
    expect(await codeOf(await requireRole(req(t1)))).toEqual([403, "forbidden_role"]);
    expect(await codeOf(await requireRole(req(t2)))).toEqual([403, "forbidden_role"]);
  });
  for (const bad of ["Admin", " admin", "", null, "owner", "SUPER_ADMIN", 1, ["super_admin"]]) {
    it(`S14 role ${JSON.stringify(bad)} → 403 forbidden_role (requireRole and requireUser)`, async () => {
      setRole(bad);
      expect(await codeOf(await requireRole(req(await mint())))).toEqual([403, "forbidden_role"]);
      expect(await codeOf(await requireUser(req(await mint())))).toEqual([403, "forbidden_role"]);
    });
  }
});

describe("S15 mandatory TOTP (aal2) for console roles", () => {
  it("super_admin with aal1 → 403 mfa_required", async () => {
    expect(await codeOf(await requireRole(req(await mint({ aal: "aal1" }))))).toEqual([403, "mfa_required"]);
  });
  it("super_admin with no aal claim → 403 mfa_required", async () => {
    expect(await codeOf(await requireRole(req(await mint({ aal: undefined }))))).toEqual([403, "mfa_required"]);
  });
  it("super_admin with aal 'AAL2' (wrong case) → 403 mfa_required", async () => {
    expect(await codeOf(await requireRole(req(await mint({ aal: "AAL2" }))))).toEqual([403, "mfa_required"]);
  });
  it("plain user with aal1: the role check comes first → 403 forbidden_role", async () => {
    setRole("user");
    expect(await codeOf(await requireRole(req(await mint({ aal: "aal1" }))))).toEqual([403, "forbidden_role"]);
  });
  it("admin with aal1 → 403 forbidden_role (not a console role)", async () => {
    setRole("admin");
    expect(await codeOf(await requireRole(req(await mint({ aal: "aal1" }))))).toEqual([403, "forbidden_role"]);
  });
  it("no profile with aal1: no_profile comes first", async () => {
    state.rows = [];
    expect(await codeOf(await requireRole(req(await mint({ aal: "aal1" }))))).toEqual([403, "no_profile"]);
  });
  it("requireUser does not require aal2 and reports aal", async () => {
    const r = await requireUser(req(await mint({ aal: "aal1" })));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.user).toEqual({ id: SUB, email: "cook@example.com", role: "super_admin", aal: "aal1" });
  });
  it("requireUser maps a missing aal claim to aal1", async () => {
    const r = await requireUser(req(await mint({ aal: undefined })));
    expect(r.ok && r.user.aal).toBe("aal1");
  });
});

describe("S12 environment → 503 auth_unavailable before any fetch", () => {
  const cases: Array<[string, string | undefined, string | undefined]> = [
    ["URL missing", undefined, PUBLISHABLE],
    ["URL not https", "http://abcdefghijklmnopqrst.supabase.co", PUBLISHABLE],
    ["URL on another domain", "https://abcdefghijklmnopqrst.supabase.co.evil.example", PUBLISHABLE],
    ["URL with a path", "https://abcdefghijklmnopqrst.supabase.co/x", PUBLISHABLE],
    ["URL with a short ref", "https://abc.supabase.co", PUBLISHABLE],
    ["URL on a non-loopback http host", "http://10.0.0.1:54321", PUBLISHABLE],
    ["key missing", "https://abcdefghijklmnopqrst.supabase.co", undefined],
    ["secret key", "https://abcdefghijklmnopqrst.supabase.co", SECRET_LIKE],
    ["legacy JWT-style key", "https://abcdefghijklmnopqrst.supabase.co", ["eyJhbGciOiJIUzI1NiJ9", "eyJyb2xlIjoiYW5vbiJ9", "c2lnbmF0dXJl"].join(".")],
    ["key with a space", "https://abcdefghijklmnopqrst.supabase.co", "sb_publishable_abc def"],
  ];
  for (const [name, url, key] of cases) {
    it(name, async () => {
      vi.stubEnv("SUPABASE_URL", url as string);
      vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", key as string);
      if (url === undefined) delete process.env.SUPABASE_URL;
      if (key === undefined) delete process.env.SUPABASE_PUBLISHABLE_KEY;
      const t = await mint();
      expect(await codeOf(await requireRole(req(t)))).toEqual([503, "auth_unavailable"]);
      expect(await codeOf(await requireUser(req(t)))).toEqual([503, "auth_unavailable"]);
      expect(fakeFetch).not.toHaveBeenCalled();
      expect(readSupabaseEnv()).toBeNull();
    });
  }
  it("accepts a hosted project URL with one trailing slash, and a loopback fake when the site itself is local (e2e)", () => {
    vi.stubEnv("SUPABASE_URL", "https://abcdefghijklmnopqrst.supabase.co/");
    expect(readSupabaseEnv()).toEqual({ supabaseUrl: "https://abcdefghijklmnopqrst.supabase.co", publishableKey: PUBLISHABLE });
    vi.stubEnv("URL", "http://127.0.0.1:8888");
    vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:54321");
    expect(readSupabaseEnv()?.supabaseUrl).toBe("http://127.0.0.1:54321");
    vi.stubEnv("URL", "http://localhost:8888");
    vi.stubEnv("SUPABASE_URL", "http://localhost:8999");
    expect(readSupabaseEnv()?.supabaseUrl).toBe("http://localhost:8999");
  });

  // Vera, Wave C item 1a: a loopback SUPABASE_URL on a deployed site is misconfiguration, never a fallback.
  const loopbackDenied: Array<[string, Record<string, string | undefined>]> = [
    ["site URL unset", { URL: undefined }],
    ["site URL is the production https URL", { URL: "https://soflo.netlify.app" }],
    ["site URL is a non-loopback http host", { URL: "http://10.0.0.5:8888" }],
    ["CONTEXT=production even with a loopback site URL", { URL: "http://127.0.0.1:8888", CONTEXT: "production" }],
    ["CONTEXT=deploy-preview", { URL: "http://localhost:8888", CONTEXT: "deploy-preview" }],
    ["CONTEXT=branch-deploy", { URL: "http://localhost:8888", CONTEXT: "branch-deploy" }],
  ];
  for (const [name, env] of loopbackDenied) {
    it(`rejects a loopback SUPABASE_URL when ${name} (503, no fetch)`, async () => {
      vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:54321");
      for (const [k, v] of Object.entries(env)) {
        vi.stubEnv(k, v as string);
        if (v === undefined) delete process.env[k];
      }
      expect(readSupabaseEnv()).toBeNull();
      const t = await mint();
      expect(await codeOf(await requireUser(req(t)))).toEqual([503, "auth_unavailable"]);
      expect(fakeFetch).not.toHaveBeenCalled();
      const res = await configHandler(new Request("https://site.test/api/config"));
      expect(res.status).toBe(503);
      expect(((await res.json()) as { code: string }).code).toBe("config_missing");
    });
  }
});

describe("S13 Supabase down or slow → 503 auth_unavailable (never 401)", () => {
  it("JWKS answers HTTP 500", async () => {
    state.jwks = "500";
    expect(await codeOf(await requireRole(req(await mint())))).toEqual([503, "auth_unavailable"]);
  });
  it("JWKS unreachable", async () => {
    state.jwks = "throw";
    expect(await codeOf(await requireRole(req(await mint())))).toEqual([503, "auth_unavailable"]);
  });
  it("JWKS is not JSON", async () => {
    state.jwks = "badjson";
    expect(await codeOf(await requireRole(req(await mint())))).toEqual([503, "auth_unavailable"]);
  });
  it("JWKS times out (3 s)", async () => {
    state.jwks = "hang";
    const started = Date.now();
    expect(await codeOf(await requireRole(req(await mint())))).toEqual([503, "auth_unavailable"]);
    expect(Date.now() - started).toBeLessThan(4500);
  }, 10_000);
  it("JWKS back up: the same token verifies", async () => {
    const t = await mint();
    state.jwks = "500";
    expect(await codeOf(await requireRole(req(t)))).toEqual([503, "auth_unavailable"]);
    state.jwks = "ok";
    expect(await codeOf(await requireRole(req(t)))).toEqual([200, "ok"]);
  });
  for (const mode of ["500", "401", "403", "throw", "badjson", "object", "two"] as const) {
    it(`profiles lookup ${mode} → 503`, async () => {
      state.rest = mode;
      expect(await codeOf(await requireRole(req(await mint())))).toEqual([503, "auth_unavailable"]);
      expect(await codeOf(await requireUser(req(await mint())))).toEqual([503, "auth_unavailable"]);
    });
  }
  it("profiles lookup times out (5 s)", async () => {
    state.rest = "hang";
    const started = Date.now();
    expect(await codeOf(await requireRole(req(await mint())))).toEqual([503, "auth_unavailable"]);
    expect(Date.now() - started).toBeLessThan(6500);
  }, 12_000);
  it("503 responses carry Retry-After", async () => {
    state.jwks = "500";
    const r = await requireRole(req(await mint()));
    if (!r.ok) expect(r.response.headers.get("retry-after")).toBe("30");
  });
});

describe("what the gate sends to Supabase", () => {
  it("JWKS and profiles URLs, apikey = publishable key, Bearer = the caller's token, redirects refused", async () => {
    const t = await mint();
    await requireRole(req(t));
    expect(state.calls.map((c) => c.url)).toEqual([
      `${BASE}/auth/v1/.well-known/jwks.json`,
      `${BASE}/rest/v1/profiles?select=id,role&id=eq.${SUB}`,
    ]);
    const rest = state.calls[1];
    expect(rest.headers.get("apikey")).toBe(PUBLISHABLE);
    expect(rest.headers.get("authorization")).toBe(`Bearer ${t}`);
    expect(rest.redirect).toBe("error");
  });
  it("the JWKS is fetched once for many requests (cached)", async () => {
    for (let i = 0; i < 5; i++) await requireRole(req(await mint()));
    expect(state.calls.filter((c) => c.url.endsWith("/jwks.json")).length).toBe(1);
  });
  it("a token that fails verification never reaches the profiles endpoint", async () => {
    await requireRole(req(await mint({ aud: "anon" })));
    expect(state.calls.some((c) => c.url.includes("/rest/v1/"))).toBe(false);
  });
});

describe("responses and logs leak nothing", () => {
  it("error body is {error, code}, no-store, and never echoes the token or email", async () => {
    setRole("user");
    const t = await mint();
    const r = await requireRole(req(t));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.response.headers.get("cache-control")).toBe("no-store");
    expect(r.response.headers.get("content-type")).toMatch(/^application\/json/);
    const text = await r.response.text();
    expect(Object.keys(JSON.parse(text)).sort()).toEqual(["code", "error"]);
    expect(text).not.toContain(t);
    expect(text).not.toContain("cook@example.com");
  });
  it("logs carry the code and sub only: no token, no header, no email", async () => {
    const t = await mint({ aal: "aal1" });
    await requireRole(req(t));
    state.rows = [];
    await requireRole(req(t));
    await requireRole(req(await mint({ exp: 1 })));
    const logged = warn.mock.calls.map((c) => c.join(" ")).join("\n");
    expect(logged).toContain("mfa_required");
    expect(logged).toContain("no_profile");
    expect(logged).toContain("auth_invalid");
    expect(logged).toContain(SUB);
    expect(logged).not.toContain(t.split(".")[2]);
    expect(logged).not.toContain("cook@example.com");
    expect(logged.toLowerCase()).not.toContain("bearer");
  });
});

// ---------------------------------------------------------------------------------------------
describe("GET /api/me (S18)", () => {
  it("a plain user → 200 {id, email, role, aal}, no-store", async () => {
    setRole("user");
    const res = await meHandler(req(await mint({ aal: "aal1" }), { path: "/api/me" }));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ id: SUB, email: "cook@example.com", role: "user", aal: "aal1" });
  });
  it("super_admin with aal1 → 200 (me does not require aal2) so the browser can route to TOTP", async () => {
    const res = await meHandler(req(await mint({ aal: "aal1" }), { path: "/api/me" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ role: "super_admin", aal: "aal1" });
  });
  it("no token → 401 auth_required", async () => {
    const res = await meHandler(req(undefined, { path: "/api/me" }));
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ code: "auth_required" });
  });
  it("no profile → 403 no_profile", async () => {
    state.rows = [];
    const res = await meHandler(req(await mint(), { path: "/api/me" }));
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: "no_profile" });
  });
  it("POST → 405", async () => {
    const res = await meHandler(new Request("https://site.example/api/me", { method: "POST" }));
    expect(res.status).toBe(405);
  });
});

describe("GET /api/config (S12, S18)", () => {
  it("returns exactly {supabaseUrl, publishableKey}, no-store, and makes no fetch", async () => {
    const res = await configHandler(new Request("https://site.example/api/config"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = await res.json();
    expect(body).toEqual({ supabaseUrl: BASE, publishableKey: PUBLISHABLE });
    expect(JSON.stringify(body)).not.toMatch(/sb_secret_|eyJ/);
    expect(fakeFetch).not.toHaveBeenCalled();
  });
  const bad: Array<[string, string | undefined, string | undefined]> = [
    ["URL missing", undefined, PUBLISHABLE],
    ["key missing", "https://abcdefghijklmnopqrst.supabase.co", undefined],
    ["key without the sb_publishable_ prefix", "https://abcdefghijklmnopqrst.supabase.co", "pk_live_abcdef"],
    ["secret key in the publishable slot", "https://abcdefghijklmnopqrst.supabase.co", SECRET_LIKE],
    ["malformed URL", "https://evil.example", PUBLISHABLE],
  ];
  for (const [name, url, key] of bad) {
    it(`${name} → 503 config_missing, nothing else returned`, async () => {
      vi.stubEnv("SUPABASE_URL", url as string);
      vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", key as string);
      if (url === undefined) delete process.env.SUPABASE_URL;
      if (key === undefined) delete process.env.SUPABASE_PUBLISHABLE_KEY;
      const res = await configHandler(new Request("https://site.example/api/config"));
      expect(res.status).toBe(503);
      expect(res.headers.get("cache-control")).toBe("no-store");
      const text = await res.text();
      expect(JSON.parse(text)).toEqual({ error: expect.any(String), code: "config_missing" });
      if (key) expect(text).not.toContain(key);
    });
  }
  it("POST → 405", async () => {
    const res = await configHandler(new Request("https://site.example/api/config", { method: "POST" }));
    expect(res.status).toBe(405);
  });
});
