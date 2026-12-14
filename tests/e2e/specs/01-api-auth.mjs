// API security: the console gate (netlify/lib/auth.ts) on every console route, /api/me and /api/config.
// Cases follow docs/security-supabase-auth.md S1-S21 and the must-pass list in the testing-automation skill.
// ORDER MATTERS for the first test: jose caches the key set after the first successful fetch, so "JWKS down"
// is only observable while the cache is still cold. Nothing before it verifies a token.
import { USERS } from "../../fakes/supabase.mjs";
import { assert, deepEqual, equal } from "../lib/harness.mjs";

const ID = "11111111-1111-4111-8111-111111111111"; // a well-formed proposal/job id that does not exist

/** Every console route with the method the real page uses. */
const CONSOLE_ROUTES = [
  ["GET", "/api/agents"],
  ["POST", "/api/agents/frontend-engineer/chat", { messages: [{ role: "user", content: "hi" }] }],
  ["POST", "/api/agents/frontend-engineer/jobs", { messages: [{ role: "user", content: "hi" }] }],
  ["GET", `/api/jobs/${ID}`],
  ["GET", "/api/proposals"],
  ["GET", `/api/proposals/${ID}`],
  ["POST", `/api/proposals/${ID}/approve`, {}],
  ["POST", `/api/proposals/${ID}/reject`, {}],
];

export default function (t, ctx) {
  const { api, supabase, github } = ctx;
  const call = (route, token, extra = {}) => {
    const [method, path, body] = route;
    return api(path, { method, token, body, ...extra });
  };
  const expectDeny = (r, status, code, label) => {
    equal(r.status, status, `${label}: status`);
    equal(r.json?.code, code, `${label}: code`);
    assert(typeof r.json?.error === "string" && r.json.error.length > 0, `${label}: has a user message`);
    equal(r.headers.get("cache-control"), "no-store", `${label}: cache-control`);
  };

  t.test("JWKS unreachable (cold cache) -> 503 auth_unavailable, not 401", async () => {
    supabase.fault.jwks = 500;
    try {
      const r = await api("/api/me", { token: await ctx.token("superAal2") });
      expectDeny(r, 503, "auth_unavailable", "jwks 500");
      assert(r.headers.get("retry-after"), "503 carries Retry-After");
    } finally {
      supabase.resetFaults();
    }
  });

  t.test("no Authorization header -> 401 auth_required on every console route and /api/me", async () => {
    for (const route of [...CONSOLE_ROUTES, ["GET", "/api/me"]]) {
      const r = await call(route, null);
      expectDeny(r, 401, "auth_required", `${route[0]} ${route[1]}`);
      equal(r.headers.get("www-authenticate"), "Bearer", `${route[1]}: WWW-Authenticate`);
    }
  });

  t.test("non-Bearer or malformed header -> 401 auth_required", async () => {
    for (const h of ["Basic dXNlcjpwYXNz", "Bearer", "Bearer short", "bearer lowercase.token.value.here.xxxxx", `Bearer ${"a".repeat(5000)}`, "Bearer has space.in.token.xxxxxxxxxxxx yy"]) {
      const r = await api("/api/agents", { headers: { authorization: h } });
      expectDeny(r, 401, "auth_required", `header ${h.slice(0, 12)}`);
    }
  });

  t.test("bad tokens -> 401 auth_invalid (garbage, expired, wrong issuer/audience, alg none, HS256 confusion, foreign key, anon, service role claim, no sub)", async () => {
    const now = Math.floor(Date.now() / 1000);
    const cases = {
      garbage: "aaaaaaaaaaaaaaaaaaaa.bbbbbbbbbbbbbbbbbbbb.cccccccccccccccccccc",
      "expired (beyond tolerance)": await ctx.token("superAal2", { exp: now - 600 }),
      "wrong issuer": await ctx.token("superAal2", { iss: "https://evil.example/auth/v1" }),
      "wrong audience": await ctx.token("superAal2", { aud: "service" }),
      "alg none": await ctx.token("superAal2", { alg: "none" }),
      "HS256 signed with the public key": await ctx.token("superAal2", { alg: "HS256" }),
      "signed by another key, same kid": await ctx.token("superAal2", { wrongKey: true }),
      "anonymous user": await ctx.token("superAal2", { anonymous: true }),
      "role claim anon": await ctx.token("superAal2", { roleClaim: "anon" }),
      "role claim service_role": await ctx.token("superAal2", { roleClaim: "service_role" }),
      "sub is not a uuid": await ctx.token("superAal2", { sub: "not-a-uuid" }),
      "no exp": await ctx.token("superAal2", { omit: ["exp"] }),
    };
    for (const [label, token] of Object.entries(cases)) {
      for (const route of [["GET", "/api/me"], ["GET", "/api/agents"], ["GET", "/api/proposals"]]) {
        const r = await call(route, token);
        expectDeny(r, 401, "auth_invalid", `${label} -> ${route[1]}`);
      }
    }
  });

  t.test("error bodies never echo the token or its claims", async () => {
    const token = await ctx.token("superAal2", { wrongKey: true });
    const r = await api("/api/agents", { token });
    assert(!r.text.includes(token), "token not echoed");
    assert(!r.text.includes(USERS.superAal2.email), "email not echoed");
  });

  t.test("signed in without a profiles row -> 403 no_profile on every console route", async () => {
    const token = await ctx.token("noProfile", { aal: "aal2" });
    for (const route of CONSOLE_ROUTES) expectDeny(await call(route, token), 403, "no_profile", `${route[1]}`);
  });

  t.test("role user -> 403 forbidden_role on every console route (even with aal2: role is checked first)", async () => {
    for (const aal of ["aal1", "aal2"]) {
      const token = await ctx.token("user", { aal });
      for (const route of CONSOLE_ROUTES) expectDeny(await call(route, token), 403, "forbidden_role", `user ${aal} ${route[1]}`);
    }
  });

  t.test("role admin -> 403 forbidden_role on every console route (CLAUDE.md D5: super_admin only)", async () => {
    for (const aal of ["aal1", "aal2"]) {
      const token = await ctx.token("admin", { aal });
      for (const route of CONSOLE_ROUTES) expectDeny(await call(route, token), 403, "forbidden_role", `admin ${aal} ${route[1]}`);
    }
  });

  t.test("super_admin with aal1 (no TOTP step-up) -> 403 mfa_required on every console route", async () => {
    const token = await ctx.token("superAal1", { aal: "aal1" });
    for (const route of CONSOLE_ROUTES) expectDeny(await call(route, token), 403, "mfa_required", `${route[1]}`);
  });

  t.test("super_admin with NO aal claim -> 403 mfa_required (a missing claim is aal1)", async () => {
    const token = await ctx.token("superAal2", { omit: ["aal"] });
    expectDeny(await api("/api/agents", { token }), 403, "mfa_required", "no aal claim");
  });

  t.test("super_admin with aal2 -> 200 on GET /api/agents", async () => {
    const r = await api("/api/agents", { token: await ctx.token("superAal2") });
    equal(r.status, 200, "status");
    assert(Array.isArray(r.json?.agents) && r.json.agents.length > 0, "agents listed");
    equal(r.headers.get("cache-control"), "no-store", "cache-control");
  });

  t.test("a role claimed in user_metadata / app_metadata changes nothing", async () => {
    const token = await ctx.token("user", {
      aal: "aal2",
      userMetadata: { role: "super_admin" },
      appMetadata: { role: "super_admin" },
      extra: { user_role: "super_admin" },
    });
    expectDeny(await api("/api/agents", { token }), 403, "forbidden_role", "metadata role");
  });

  t.test("unknown role value in profiles -> 403 forbidden_role", async () => {
    const id = USERS.user.id;
    for (const role of ["owner", "Super_Admin", "super_admin ", ""]) {
      supabase.setProfile(id, role);
      try {
        expectDeny(await api("/api/agents", { token: await ctx.token("user", { aal: "aal2" }) }), 403, "forbidden_role", `role ${JSON.stringify(role)}`);
      } finally {
        supabase.setProfile(id, "user");
      }
    }
  });

  t.test("demotion applies on the very next request (role is read every time, never cached)", async () => {
    const token = await ctx.token("superAal2");
    equal((await api("/api/agents", { token })).status, 200, "before demotion");
    supabase.setProfile(USERS.superAal2.id, "user");
    try {
      expectDeny(await api("/api/agents", { token }), 403, "forbidden_role", "after demotion");
    } finally {
      supabase.setProfile(USERS.superAal2.id, "super_admin");
    }
    equal((await api("/api/agents", { token })).status, 200, "after restore");
  });

  t.test("profiles lookup failures fail closed -> 503 auth_unavailable (500, two rows, not an array, a row for someone else -> 403 profile_mismatch)", async () => {
    const token = await ctx.token("superAal2");
    try {
      supabase.fault.profiles = 500;
      expectDeny(await api("/api/agents", { token }), 503, "auth_unavailable", "profiles 500");
      supabase.fault.profiles = 401;
      expectDeny(await api("/api/agents", { token }), 503, "auth_unavailable", "profiles 401");
      supabase.fault.profiles = "many";
      expectDeny(await api("/api/agents", { token }), 503, "auth_unavailable", "two rows");
      supabase.fault.profiles = "notarray";
      expectDeny(await api("/api/agents", { token }), 503, "auth_unavailable", "not an array");
      supabase.fault.profiles = "mismatch";
      expectDeny(await api("/api/agents", { token }), 403, "profile_mismatch", "row for another user");
    } finally {
      supabase.resetFaults();
    }
  });

  t.test("profiles lookup slower than 5 s -> 503 auth_unavailable", async () => {
    supabase.fault.profilesDelayMs = 5600;
    try {
      expectDeny(await api("/api/agents", { token: await ctx.token("superAal2") }), 503, "auth_unavailable", "slow profiles");
    } finally {
      supabase.resetFaults();
    }
  }, { timeoutMs: 20_000 });

  t.test("SUPABASE_URL / key misconfigured -> 503 auth_unavailable (gate) and 503 config_missing (/api/config)", async () => {
    const saved = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_PUBLISHABLE_KEY };
    const secretKeyShape = "sb_" + "secret_" + "x".repeat(24); // built at run time so the repo holds no key-shaped literal
    try {
      for (const [label, url, key] of [
        ["missing url", "", saved.key],
        ["missing key", saved.url, ""],
        ["secret key instead of publishable", saved.url, secretKeyShape],
        ["legacy JWT-style key", saved.url, "eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.xxxxxxxxxxxxxxxxxxxx"],
        ["non-loopback http url", "http://example.com", saved.key],
      ]) {
        process.env.SUPABASE_URL = url;
        process.env.SUPABASE_PUBLISHABLE_KEY = key;
        const cfg = await api("/api/config");
        expectDeny(cfg, 503, "config_missing", `${label}: /api/config`);
        assert(!cfg.text.includes(key || "no-key"), `${label}: config does not echo the key`);
        expectDeny(await api("/api/agents", { token: await ctx.token("superAal2") }), 503, "auth_unavailable", `${label}: gate`);
      }
    } finally {
      process.env.SUPABASE_URL = saved.url;
      process.env.SUPABASE_PUBLISHABLE_KEY = saved.key;
    }
  });

  t.test("/api/config returns exactly {supabaseUrl, publishableKey}, uncached, publishable key only", async () => {
    const r = await api("/api/config");
    equal(r.status, 200, "status");
    deepEqual(Object.keys(r.json).sort(), ["publishableKey", "supabaseUrl"], "keys");
    equal(r.json.supabaseUrl, supabase.url, "url");
    assert(r.json.publishableKey.startsWith("sb_publishable_"), "publishable prefix");
    equal(r.headers.get("cache-control"), "no-store", "cache-control");
    for (const forbidden of ["secret", "service_role", "anon"]) assert(!r.text.toLowerCase().includes(forbidden), `no "${forbidden}" in /api/config`);
  });

  t.test("/api/me returns {id,email,role,aal}, no-store, for each role and any aal", async () => {
    for (const [key, aal, role] of [["user", "aal1", "user"], ["admin", "aal2", "admin"], ["superAal1", "aal1", "super_admin"], ["superAal2", "aal2", "super_admin"]]) {
      const r = await api("/api/me", { token: await ctx.token(key, { aal }) });
      equal(r.status, 200, `${key}: status`);
      deepEqual(r.json, { id: USERS[key].id, email: USERS[key].email, role, aal }, `${key}: body`);
      equal(r.headers.get("cache-control"), "no-store", `${key}: cache-control`);
    }
    expectDeny(await api("/api/me", { token: await ctx.token("noProfile") }), 403, "no_profile", "/api/me no profile");
  });

  t.test("POST with a foreign Origin -> 403 bad_origin (valid super_admin token; unauthenticated stays 401)", async () => {
    const token = await ctx.token("superAal2");
    const before = github.head();
    for (const [method, path] of [["POST", "/api/agents/frontend-engineer/chat"], ["POST", `/api/proposals/${ID}/approve`], ["POST", `/api/proposals/${ID}/reject`], ["POST", "/api/agents/frontend-engineer/jobs"]]) {
      const r = await api(path, { method, token, origin: "https://evil.example", body: { messages: [{ role: "user", content: "hi" }] } });
      expectDeny(r, 403, "bad_origin", `foreign Origin ${path}`);
      const fs = await api(path, { method, token, headers: { "sec-fetch-site": "cross-site" }, body: {} });
      expectDeny(fs, 403, "bad_origin", `cross-site fetch metadata ${path}`);
      const anon = await api(path, { method, origin: "https://evil.example", body: {} });
      equal(anon.status, 401, `unauthenticated + foreign origin ${path}`);
    }
    equal(github.head(), before, "main untouched");
  });

  t.test("POST without JSON content-type -> 415; same-origin and Origin-less (non-browser) POSTs pass the gate", async () => {
    const token = await ctx.token("superAal2");
    const bad = await api(`/api/proposals/${ID}/approve`, { method: "POST", token, headers: { "content-type": "text/plain" }, raw: "{}" });
    equal(bad.status, 415, "text/plain");
    equal(bad.json?.code, "bad_content_type", "code");
    const same = await api(`/api/proposals/${ID}/approve`, { method: "POST", token, body: {} });
    equal(same.status, 404, "same origin reaches the handler (proposal does not exist)");
    equal(same.json?.code, "proposal_not_found", "code");
    const none = await api(`/api/proposals/${ID}/approve`, { method: "POST", token, origin: null, body: {} });
    equal(none.status, 404, "no Origin header (curl) reaches the handler");
  });

  t.test("role never comes from the request body: a user posting {role:'super_admin'} is still 403", async () => {
    const r = await api(`/api/proposals/${ID}/approve`, { method: "POST", token: await ctx.token("user", { aal: "aal2" }), body: { role: "super_admin", aal: "aal2" } });
    expectDeny(r, 403, "forbidden_role", "body role");
  });
}
