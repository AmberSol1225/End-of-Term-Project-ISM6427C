// tests/e2e/mock-console-server.mjs — a local fake of the site for the Agent Console UI tests (Ines).
// Serves public/ with the production CSP from netlify.toml, applies the /console/* rewrite, and fakes
// /api/config, /api/me, /api/agents, the chat SSE stream, jobs, proposals, approve and reject, plus the one
// Supabase Auth endpoint the console can reach (POST /auth/v1/logout). No real network, Claude, GitHub or Supabase.
//
//   node tests/e2e/mock-console-server.mjs [port]      starts it by hand (prints the URL)
//   import { startMock } from "./mock-console-server.mjs"
//
// Test control: POST /__mock/set {…scenario…}, POST /__mock/reset, GET /__mock/log (requests the console made).
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { dirname, extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const PUBLIC = join(ROOT, "public");

export const IDS = {
  ok: "11111111-1111-4111-8111-111111111111",
  stale: "22222222-2222-4222-8222-222222222222",
  reject: "33333333-3333-4333-8333-333333333333",
  blocked: "44444444-4444-4444-8444-444444444444",
  cap: "55555555-5555-4555-8555-555555555555",
  guard: "66666666-6666-4666-8666-666666666666",
  github: "77777777-7777-4777-8777-777777777777",
  done: "88888888-8888-4888-8888-888888888888",
  job: "99999999-9999-4999-8999-999999999999",
};
export const TOKEN = "mock-access-token";
export const HOSTILE = "<img src=x onerror=window.pwned=1>";

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".ico": "image/x-icon" };

async function readCsp() {
  const toml = await readFile(join(ROOT, "netlify.toml"), "utf8");
  const m = /Content-Security-Policy\s*=\s*"([^"]+)"/.exec(toml);
  if (!m) throw new Error("no Content-Security-Policy in netlify.toml");
  return m[1];
}

const AGENTS = [
  { slug: "orchestrator", name: "orchestrator", persona: "Marisol", role: "Orchestrator", model: "opus", modelId: "claude-opus-5-5", modelReason: "Plans and routes work across the team.", personality: "Calm and organised. Breaks a goal into small tasks.", description: "Plans, delegates and reports.", skills: ["orchestration-and-handoffs"], knowledge: [{ title: "Delegation templates", kind: "doc" }] },
  { slug: "frontend-engineer", name: "frontend-engineer", persona: "Inés", role: "Frontend Engineer", model: "sonnet", modelId: "claude-sonnet-5-5", modelReason: "Fast and careful with small pages.", personality: "Tidy and semantic-HTML-first. Suspicious of frameworks you don't need.", description: "Builds pages in public/.", skills: ["frontend-implementation"], knowledge: [{ title: "Safe DOM rendering", kind: "doc" }, { title: "Streaming fetch for chat", kind: "doc" }, { title: "Worked examples", kind: "examples" }] },
];

function unified(path, before, after) {
  const a = before === null ? [] : before.split("\n");
  const b = after === null ? [] : after.split("\n");
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let ea = a.length, eb = b.length;
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
  const out = [`--- ${before === null ? "/dev/null" : `a/${path}`}`, `+++ ${after === null ? "/dev/null" : `b/${path}`}`];
  const ctxFrom = Math.max(0, s - 2), ctxTo = Math.min(a.length, ea + 2);
  out.push(`@@ -${ctxFrom + 1},${ctxTo - ctxFrom} +${ctxFrom + 1},${ctxTo - ctxFrom - (ea - s) + (eb - s)} @@`);
  for (let i = ctxFrom; i < s; i++) out.push(" " + a[i]);
  for (let i = s; i < ea; i++) out.push("-" + a[i]);
  for (let i = s; i < eb; i++) out.push("+" + b[i]);
  for (let i = ea; i < ctxTo; i++) out.push(" " + a[i]);
  return { diff: out.join("\n") + "\n", added: eb - s, removed: ea - s };
}

function makeFile(path, before, after, extra = {}) {
  const d = unified(path, before, after);
  return { path, change: before === null ? "add" : after === null ? "delete" : "modify", allowed: true, reason: null, added: d.added, removed: d.removed, before, after, diff: d.diff, ...extra };
}

function freshProposals() {
  const css = makeFile("public/css/app.css", ":root {\n  --accent: #0b7a75;\n  --bg: #f5f5f7;\n}\n-- a SQL-style comment\n.btn { color: red; }", ":root {\n  --accent: #0a6e69;\n  --bg: #f5f5f7;\n}\n.btn { color: red; }\n/* " + HOSTILE + " */");
  const notes = makeFile("docs/menu-notes.md", null, "# Menu notes\n<script>window.pwned = 1</script>\nTeal header.");
  const base = (id, over) => {
    const files = over.files || [css, notes];
    const t = { files: files.length, added: files.reduce((n, f) => n + f.added, 0), removed: files.reduce((n, f) => n + f.removed, 0), blocked: files.filter((f) => !f.allowed).length };
    return { id, status: "pending", statusLabel: "Pending", agent: "frontend-engineer", agentName: "Inés", model: "claude-sonnet-5-5", title: "Make the header teal", summary: "Darker teal accent for contrast.\n\nAlso adds menu notes. " + HOSTILE, source: { kind: "chat" }, createdAt: "2026-12-14T15:04:00.000Z", updatedAt: "2026-12-14T15:04:00.000Z", baseCommitSha: "abc1234abc1234", decidedAt: null, decidedBy: null, commitSha: null, commitUrl: null, rejectReason: null, error: null, staleFiles: [], proposalErrors: [], totals: t, files, approvalsLeftToday: 7, approvalsCap: 10, canApprove: t.blocked === 0, ...over };
  };
  return {
    [IDS.ok]: base(IDS.ok, {}),
    [IDS.stale]: base(IDS.stale, { title: "Reword the footer (stale)" }),
    [IDS.reject]: base(IDS.reject, { title: "Add a dish note (reject me)", files: [notes] }),
    [IDS.blocked]: base(IDS.blocked, { title: "Edit a function (blocked)", files: [css, makeFile("netlify/functions/me.mts", "a", "b", { allowed: false, reason: "this path can't be changed from the console" })] }),
    [IDS.cap]: base(IDS.cap, { title: "Daily limit case", approvalsLeftToday: 0, canApprove: false }),
    [IDS.guard]: base(IDS.guard, { title: "Guardrail case" }),
    [IDS.github]: base(IDS.github, { title: "GitHub error case" }),
    [IDS.done]: base(IDS.done, { title: "Already published", status: "committed", statusLabel: "Published", commitSha: "deadbeefcafe1234", commitUrl: "https://github.com/example/repo/commit/deadbeefcafe1234", canApprove: false }),
  };
}

export const defaultScenario = () => ({
  me: { id: "user-1", email: "lead@example.test", role: "super_admin", aal: "aal2" }, // or {status, code, error} to fail
  agentsStatus: 200,
  chat: "proposal", // proposal | slow | deadline | budget | error | text
  approve: "ok", // ok | delay (300 ms, then ok)
  approveDelayMs: 0,
  jobPolls: 3,
  jobs: "ok", // ok | too_many (429 too_many_jobs, the exact server text from netlify/functions/agent-jobs.mts)
});

export async function startMock({ port = 0 } = {}) {
  const csp = await readCsp();
  let sc = defaultScenario();
  let proposals = freshProposals();
  let log = [];
  let jobPoll = 0;

  const send = (res, status, body, headers = {}) => {
    res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", ...headers });
    res.end(JSON.stringify(body));
  };
  const err = (res, status, code, error, extra = {}) => send(res, status, { error, code, ...extra });
  const readBody = (req) => new Promise((ok) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => { try { ok(b ? JSON.parse(b) : {}); } catch { ok({}); } }); });
  const sse = (res, ev, data) => res.write(`event: ${ev}\ndata: ${JSON.stringify({ type: ev, ...data })}\n\n`);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function api(req, res, url) {
    const path = url.pathname;
    const method = req.method;
    if (path === "/api/config" && method === "GET") {
      const proto = "http";
      return send(res, 200, { supabaseUrl: `${proto}://${req.headers.host}`, publishableKey: "sb_publishable_mockmockmockmock0000" });
    }
    const auth = req.headers.authorization || "";
    const entry = { method, path: path + url.search, auth: auth === `Bearer ${TOKEN}`, at: Date.now() };
    log.push(entry);
    if (auth !== `Bearer ${TOKEN}`) return err(res, 401, "auth_required", "Please sign in.");
    if (path === "/api/me" && method === "GET") {
      if (sc.me.status) return err(res, sc.me.status, sc.me.code, sc.me.error || "x");
      return send(res, 200, sc.me);
    }
    // every console route: super_admin + aal2 (the real server does this in requireRole)
    if (sc.me.status) return err(res, sc.me.status, sc.me.code, sc.me.error || "x");
    if (sc.me.role !== "super_admin") return err(res, 403, "forbidden_role", "You don't have access to the Agent Console.");
    if (sc.me.aal !== "aal2") return err(res, 403, "mfa_required", "Confirm your sign-in with your authenticator app.");
    if (method === "POST") {
      const origin = req.headers.origin;
      if (origin && origin !== `http://${req.headers.host}`) return err(res, 403, "bad_origin", "That request was blocked. Reload the page and try again.");
      if (!/application\/json/.test(req.headers["content-type"] || "")) return err(res, 403, "bad_origin", "That request was blocked. Reload the page and try again.");
    }
    if (path === "/api/agents" && method === "GET") {
      if (sc.agentsStatus !== 200) return err(res, sc.agentsStatus, "agents_unavailable", "Couldn't load agents.");
      return send(res, 200, { agents: sc.noAgents ? [] : AGENTS });
    }
    let m;
    if ((m = /^\/api\/agents\/([a-z0-9-]+)\/chat$/.exec(path)) && method === "POST") {
      const body = await readBody(req);
      entry.body = body;
      if (!AGENTS.some((a) => a.slug === m[1])) return err(res, 404, "agent_not_found", "We can't find that agent.");
      if (sc.chat === "budget") return err(res, 429, "agent_budget_used", "The daily limit for agent replies is used up. Try again tomorrow.");
      res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store" });
      if (sc.chat === "error") { sse(res, "error", { code: "internal", message: "Something went wrong. Try again." }); return res.end(); }
      if (sc.chat === "slow") {
        sse(res, "text", { text: "Starting a very long answer. " });
        for (let i = 0; i < 100 && !res.destroyed; i++) { await sleep(150); if (res.destroyed) return; res.write(`event: text\ndata: ${JSON.stringify({ type: "text", text: `Word ${i} of the long answer. ` })}\n\n`); }
        sse(res, "done", { outcome: "done", truncated: false, proposalIds: [], usage: {} });
        return res.end();
      }
      if (sc.chat === "text") {
        sse(res, "text", { text: "Hello from the mock. " });
        sse(res, "done", { outcome: "done", truncated: false, proposalIds: [], usage: {} });
        return res.end();
      }
      const frames = [
        ["text", { text: "I can do that. First I will read the file.\n\n" }],
        ["tool", { name: "read_repo_file", status: "start", detail: "" }],
        ["tool", { name: "read_repo_file", status: "ok", detail: "Read public/css/app.css" }],
        ["text", { text: `Here is the plan. ${HOSTILE} stays visible text. Café “Lechón” is fine.` }],
      ];
      for (const [e, d] of frames) { sse(res, e, d); await sleep(120); }
      // one event split across two network writes
      const split = `event: proposal\ndata: ${JSON.stringify({ type: "proposal", id: IDS.ok, title: "Make the header teal", files: ["public/css/app.css", "docs/menu-notes.md"] })}\n\n`;
      res.write(split.slice(0, 30)); await sleep(80); res.write(split.slice(30));
      await sleep(80);
      if (sc.chat === "deadline") sse(res, "done", { outcome: "deadline", truncated: true, proposalIds: [IDS.ok], usage: {} });
      else sse(res, "done", { outcome: "done", truncated: false, proposalIds: [IDS.ok], usage: {} });
      return res.end();
    }
    if ((m = /^\/api\/agents\/([a-z0-9-]+)\/jobs$/.exec(path)) && method === "POST") {
      const body = await readBody(req);
      entry.body = body;
      if (sc.jobs === "too_many") return err(res, 429, "too_many_jobs", "Two jobs are already running. Wait for one to finish.");
      jobPoll = 0;
      return send(res, 202, { jobId: IDS.job, status: "queued" });
    }
    if ((m = /^\/api\/jobs\/([0-9a-f-]+)$/.exec(path)) && method === "GET") {
      jobPoll++;
      const lines = ["Waiting to start", "Read public/sw.js", "Drafted 1 file change"].slice(0, Math.min(jobPoll, 3));
      const done = jobPoll >= sc.jobPolls;
      return send(res, 200, { id: m[1], status: done ? "done" : "running", agent: "frontend-engineer", progress: lines.map((line) => ({ at: "2026-12-14T15:00:00Z", line })), resultText: done ? "I drafted the change. Please review it." : null, proposalIds: done ? [IDS.reject] : [], error: null, canContinue: false });
    }
    if (path === "/api/proposals" && method === "GET") {
      const status = url.searchParams.get("status") || "pending";
      const items = Object.values(proposals).filter((p) => status === "all" || p.status === status);
      return send(res, 200, { proposals: items.map((p) => ({ id: p.id, status: p.status, agent: p.agent, agentName: p.agentName, title: p.title, files: p.files.map((f) => f.path), createdAt: p.createdAt, commitSha: p.commitSha })), approvalsLeftToday: 7, approvalsCap: 10 });
    }
    if ((m = /^\/api\/proposals\/([0-9a-f-]+)$/.exec(path)) && method === "GET") {
      const p = proposals[m[1]];
      return p ? send(res, 200, p) : err(res, 404, "proposal_not_found", "We can't find that proposal. It may be from an older session.");
    }
    if ((m = /^\/api\/proposals\/([0-9a-f-]+)\/(approve|reject)$/.exec(path)) && method === "POST") {
      const body = await readBody(req);
      entry.body = body;
      const p = proposals[m[1]];
      if (!p) return err(res, 404, "proposal_not_found", "We can't find that proposal.");
      if (m[2] === "reject") {
        if (p.status !== "pending") return send(res, 409, { error: "This proposal is no longer pending.", code: "not_pending", status: p.status });
        p.status = "rejected"; p.statusLabel = "Rejected"; p.canApprove = false; p.rejectReason = body.reason || null;
        return send(res, 200, { status: "rejected" });
      }
      if (sc.approveDelayMs) await sleep(sc.approveDelayMs);
      if (p.status === "committed") return send(res, 200, { status: "committed", commitSha: p.commitSha, commitUrl: p.commitUrl, alreadyCommitted: true, approvalsLeftToday: 7, approvalsCap: 10 });
      if (m[1] === IDS.stale) { p.status = "stale"; p.statusLabel = "Out of date"; p.canApprove = false; return send(res, 409, { error: "Not published: main changed since this proposal. Ask the agent to redo it.", code: "stale", status: "stale", files: ["public/css/app.css"] }); }
      if (m[1] === IDS.guard) return send(res, 422, { error: "One file isn't allowed. Nothing was changed.", code: "guardrail_failed", status: "failed", errors: [] });
      if (m[1] === IDS.github) return send(res, 502, { error: "Nothing was changed. Try again.", code: "github_error", status: "pending" });
      if (sc.approveCap) return send(res, 429, { error: "Daily limit reached (10). Try tomorrow.", code: "approval_cap", approvalsLeftToday: 0, approvalsCap: 10 });
      if (m[1] === IDS.cap) return send(res, 429, { error: "Daily limit reached (10). Try tomorrow.", code: "approval_cap", approvalsLeftToday: 0, approvalsCap: 10 });
      p.status = "committed"; p.statusLabel = "Published"; p.canApprove = false;
      p.commitSha = "0123456789abcdef0123456789abcdef01234567"; p.commitUrl = "https://github.com/example/repo/commit/0123456789abcdef";
      return send(res, 200, { status: "committed", commitSha: p.commitSha, commitUrl: p.commitUrl, alreadyCommitted: false, approvalsLeftToday: 6, approvalsCap: 10 });
    }
    return err(res, 404, "not_found", "Not found.");
  }

  async function serveStatic(req, res, url) {
    let p = decodeURIComponent(url.pathname);
    if (p === "/console" || p.startsWith("/console/")) p = "/console/index.html"; // netlify.toml: /console/* -> /console/index.html (200)
    let file = normalize(join(PUBLIC, p));
    if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
    try {
      if ((await stat(file)).isDirectory()) file = join(file, "index.html");
      const data = await readFile(file);
      res.writeHead(200, { "content-type": MIME[extname(file)] || "application/octet-stream", "content-security-policy": csp, "x-content-type-options": "nosniff", "referrer-policy": "strict-origin-when-cross-origin", "cache-control": "no-store" });
      res.end(data);
    } catch {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("Not found");
    }
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    try {
      if (url.pathname.startsWith("/__mock/")) {
        if (url.pathname === "/__mock/set") { sc = { ...sc, ...(await readBody(req)) }; return send(res, 200, sc); }
        if (url.pathname === "/__mock/reset") { sc = defaultScenario(); proposals = freshProposals(); log = []; jobPoll = 0; return send(res, 200, {}); }
        if (url.pathname === "/__mock/log") return send(res, 200, log);
        if (url.pathname === "/__mock/clear-log") { log = []; return send(res, 200, {}); }
      }
      if (url.pathname === "/auth/v1/logout" && req.method === "POST") { log.push({ method: "POST", path: url.pathname + url.search, auth: true }); res.writeHead(204); return res.end(); }
      if (url.pathname.startsWith("/api/")) return await api(req, res, url);
      return await serveStatic(req, res, url);
    } catch (e) {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });
  await new Promise((ok) => server.listen(port, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { url: base, close: () => new Promise((ok) => { server.closeAllConnections?.(); server.close(ok); }), set: (o) => fetch(`${base}/__mock/set`, { method: "POST", body: JSON.stringify(o) }), reset: () => fetch(`${base}/__mock/reset`, { method: "POST" }), log: async () => (await fetch(`${base}/__mock/log`)).json() };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const mock = await startMock({ port: Number(process.argv[2]) || 8899 });
  console.log(`mock console server on ${mock.url}  (open ${mock.url}/console/)`);
}
