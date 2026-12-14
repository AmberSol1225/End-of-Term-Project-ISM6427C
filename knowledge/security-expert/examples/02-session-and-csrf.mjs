// Session cookie + CSRF guard for Console endpoints, following OWASP's Session
// Management and CSRF Prevention cheat sheets. The session store is a Map here;
// in the app it is a Netlify Blobs store keyed by sha256(token).
import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";

const SITE = "https://sabor-home.netlify.app";
const ABSOLUTE_MS = 8 * 3600_000, IDLE_MS = 3600_000;
const sha256 = (s) => createHash("sha256").update(s).digest("hex");

export function createSession(store, now = Date.now()) {
  const token = randomBytes(32).toString("base64url");               // 256 bits from a CSPRNG
  store.set(sha256(token), { created: now, seen: now });             // never store the raw token
  return { token, setCookie: `__Host-console=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${ABSOLUTE_MS / 1000}` };
}

function readCookie(req, name) {
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

export function checkCsrf(req, site = SITE) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return null;
  const sfs = req.headers.get("sec-fetch-site");
  if (sfs) { if (sfs !== "same-origin") return "cross-site request (Sec-Fetch-Site)"; }
  else if (req.headers.get("origin") !== site) return "origin mismatch";   // mandatory fallback
  if (!(req.headers.get("content-type") ?? "").startsWith("application/json")) return "json required";
  return null;
}

export function requireSession(req, store, now = Date.now()) {
  const csrf = checkCsrf(req);
  if (csrf) return { ok: false, status: 403, reason: csrf };
  const token = readCookie(req, "__Host-console");
  const rec = token && store.get(sha256(token));
  if (!rec) return { ok: false, status: 401, reason: "no session" };
  if (now - rec.created > ABSOLUTE_MS || now - rec.seen > IDLE_MS) { store.delete(sha256(token)); return { ok: false, status: 401, reason: "expired" }; }
  rec.seen = now;
  return { ok: true };
}

// ---- proof ----
const store = new Map();
const { token, setCookie } = createSession(store, 0);
console.log(setCookie.replace(token, "<token>"));
assert.match(setCookie, /^__Host-console=.+; Path=\/; Secure; HttpOnly; SameSite=Strict/);
assert.ok(!setCookie.includes("Domain="));
assert.ok(![...store.keys()].includes(token));

const req = (headers, method = "POST") => new Request(SITE + "/api/proposals/p1/approve", { method, headers });
const good = { cookie: `__Host-console=${token}`, "sec-fetch-site": "same-origin", "content-type": "application/json" };
const cases = [
  ["valid same-origin", good, 200],
  ["no cookie", { ...good, cookie: "" }, 401],
  ["forged cookie", { ...good, cookie: "__Host-console=guess" }, 401],
  ["cross-site form post", { ...good, "sec-fetch-site": "cross-site" }, 403],
  ["old browser, right Origin", { cookie: good.cookie, origin: SITE, "content-type": "application/json" }, 200],
  ["old browser, evil Origin", { cookie: good.cookie, origin: "https://evil.example", "content-type": "application/json" }, 403],
  ["text/plain body", { ...good, "content-type": "text/plain" }, 403],
];
for (const [name, headers, want] of cases) {
  const r = requireSession(req(headers), store, 60_000);
  const got = r.ok ? 200 : r.status;
  console.log(`${got === want ? "pass" : "FAIL"}  ${name} -> ${got}${r.reason ? " (" + r.reason + ")" : ""}`);
  assert.equal(got, want);
}
assert.equal(requireSession(req(good), store, 60_000 + IDLE_MS + 1).status, 401);   // idle timeout
console.log("OK 02-session-and-csrf");
