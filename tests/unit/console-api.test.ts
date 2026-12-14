// Agent Console back end: routes, approve state machine, jobs. No network, no tokens:
// Blobs, the Claude SDK, GitHub and the auth gate are in-memory fakes. The real
// pathPolicy and secretScan run, so guardrail behaviour is tested end to end.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash, createHmac } from "node:crypto";
import { fileURLToPath } from "node:url";

// ---------- fakes (hoisted so vi.mock factories can see them) ----------

const blobs = vi.hoisted(() => ({ stores: new Map<string, Map<string, { v: string; etag: string }>>(), n: 0 }));
vi.mock("@netlify/blobs", () => ({
  getStore: (opts: string | { name: string }) => {
    const name = typeof opts === "string" ? opts : opts.name;
    if (!blobs.stores.has(name)) blobs.stores.set(name, new Map());
    const m = blobs.stores.get(name)!;
    const tick = () => new Promise((r) => setTimeout(r, 0)); // let concurrent calls interleave
    return {
      async getWithMetadata(key: string) {
        await tick();
        const e = m.get(key);
        return e ? { data: JSON.parse(e.v), etag: e.etag, metadata: {} } : null;
      },
      async setJSON(key: string, value: unknown, o: { onlyIfNew?: boolean; onlyIfMatch?: string } = {}) {
        await tick();
        const e = m.get(key);
        if (o.onlyIfNew && e) return { modified: false };
        if (o.onlyIfMatch !== undefined && (!e || e.etag !== o.onlyIfMatch)) return { modified: false };
        const etag = `"e${++blobs.n}"`;
        m.set(key, { v: JSON.stringify(value), etag });
        return { modified: true, etag };
      },
      list(o: { paginate?: boolean } = {}) {
        const page = { blobs: [...m.entries()].map(([key, e]) => ({ key, etag: e.etag })), directories: [] };
        return o.paginate ? (async function* () { yield page; })() : Promise.resolve(page);
      },
      async delete(key: string) {
        m.delete(key);
      },
    };
  },
}));

type Msg = { content: { type: string; [k: string]: unknown }[]; stop_reason: string; usage?: Record<string, number> };
const claude = vi.hoisted(() => ({ script: [] as (unknown | "hang")[], calls: [] as Record<string, any>[] }));
vi.mock("@anthropic-ai/sdk", () => {
  class APIError extends Error {
    constructor(public status?: number) {
      super("api error");
    }
  }
  class Anthropic {
    static APIError = APIError;
    beta = {
      messages: {
        stream: (params: Record<string, unknown>, opts: { signal?: AbortSignal } = {}) => {
          claude.calls.push(JSON.parse(JSON.stringify(params)));
          const step = claude.script.shift();
          return {
            [Symbol.asyncIterator]: async function* () {
              if (step === undefined) throw new Error("script exhausted");
              if (step === "hang") {
                await new Promise((_, rej) => opts.signal?.addEventListener("abort", () => rej(new Error("aborted"))));
              }
              if (step instanceof Error) throw step;
              for (const b of (step as Msg).content) {
                if (b.type === "text") {
                  const t = String(b.text);
                  yield { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: t.slice(0, 3) } };
                  yield { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: t.slice(3) } };
                }
              }
            },
            finalMessage: async () => ({ id: "msg_x", type: "message", role: "assistant", usage: { input_tokens: 100, output_tokens: 20 }, ...(step as Msg) }),
          };
        },
      },
    };
  }
  return { default: Anthropic, APIError };
});

const auth = vi.hoisted(() => ({ deny: null as null | (() => Response), calls: 0 }));
vi.mock("../../netlify/lib/auth.ts", () => ({
  requireRole: async () => {
    auth.calls++;
    if (auth.deny) return { ok: false, response: auth.deny() };
    return { ok: true, user: { id: "11111111-1111-4111-8111-111111111111", email: "lead@example.test", role: "super_admin", aal: "aal2" } };
  },
}));

// ---------- fake GitHub (Git Data + Contents API) ----------

const sha1 = (s: string) => createHash("sha1").update(s).digest("hex");
const blobSha = (c: string) => {
  const b = Buffer.from(c);
  return createHash("sha1").update(`blob ${b.length}\0`).update(b).digest("hex");
};

class FakeRepo {
  trees = new Map<string, Record<string, string>>();
  commits = new Map<string, { tree: string; parents: string[]; message: string }>();
  blobStore = new Map<string, string>();
  head: string;
  calls: string[] = [];
  failNext: Record<string, number> = {}; // "POST /git/trees" -> status
  beforePatch?: () => void;
  patchAppliesThen500 = false;
  constructor(files: Record<string, string>) {
    this.head = this.addCommit(this.addTree(files), [], "init");
  }
  addTree(files: Record<string, string>) {
    const s = sha1("tree" + JSON.stringify(Object.entries(files).sort()));
    this.trees.set(s, { ...files });
    return s;
  }
  addCommit(tree: string, parents: string[], message: string) {
    const s = sha1(`commit${tree}${parents.join(",")}${message}${this.commits.size}`);
    this.commits.set(s, { tree, parents, message });
    return s;
  }
  filesAt(ref: string) {
    const c = this.commits.get(ref);
    return c ? this.trees.get(c.tree)! : null;
  }
  files() {
    return this.filesAt(this.head)!;
  }
  pushElsewhere(path: string, content: string) {
    this.head = this.addCommit(this.addTree({ ...this.files(), [path]: content }), [this.head], "someone else");
  }
  writes() {
    return this.calls.filter((c) => !c.startsWith("GET")).length;
  }
  handle = async (url: URL, init: RequestInit) => {
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer test-token-not-real");
    const method = init.method ?? "GET";
    const path = url.pathname.replace(/^\/repos\/o\/r/, "");
    const key = `${method} ${path.replace(/^(\/git\/(?:ref|refs|trees|commits)|\/contents)\/.*$/, "$1")}`;
    this.calls.push(key);
    const body = init.body ? JSON.parse(String(init.body)) : null;
    const j = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });
    if (this.failNext[key]) {
      const s = this.failNext[key];
      delete this.failNext[key];
      return j({ message: "boom" }, s);
    }
    if (method === "GET" && path === "/git/ref/heads/main") return j({ object: { sha: this.head } });
    if (method === "GET" && path.startsWith("/git/trees/")) {
      const ref = decodeURIComponent(path.split("/").pop()!);
      const files = this.filesAt(ref === "main" ? this.head : ref);
      if (!files) return j({}, 404);
      const dirs = new Set<string>();
      for (const p of Object.keys(files)) p.split("/").slice(0, -1).forEach((_, i, a) => dirs.add(a.slice(0, i + 1).join("/")));
      return j({ tree: [...[...dirs].map((d) => ({ path: d, mode: "040000", type: "tree" })), ...Object.keys(files).map((p) => ({ path: p, mode: "100644", type: "blob" }))], truncated: false });
    }
    if (method === "GET" && path.startsWith("/contents/")) {
      const p = path.slice("/contents/".length).split("/").map(decodeURIComponent).join("/");
      const files = this.filesAt(url.searchParams.get("ref") === "main" ? this.head : url.searchParams.get("ref")!);
      if (!files || !(p in files)) return j({ message: "Not Found" }, 404);
      const c = files[p];
      return j({ type: "file", sha: blobSha(c), size: Buffer.byteLength(c), encoding: "base64", content: Buffer.from(c).toString("base64") });
    }
    if (method === "GET" && path.startsWith("/git/commits/")) {
      const c = this.commits.get(path.split("/").pop()!);
      return c ? j({ tree: { sha: c.tree } }) : j({}, 404);
    }
    if (method === "POST" && path === "/git/blobs") {
      const s = blobSha(body.content);
      this.blobStore.set(s, body.content);
      return j({ sha: s }, 201);
    }
    if (method === "POST" && path === "/git/trees") {
      const files = { ...this.trees.get(body.base_tree)! };
      for (const e of body.tree) {
        if (e.sha === null) delete files[e.path];
        else files[e.path] = this.blobStore.get(e.sha)!;
      }
      return j({ sha: this.addTree(files) }, 201);
    }
    if (method === "POST" && path === "/git/commits") return j({ sha: this.addCommit(body.tree, body.parents, body.message) }, 201);
    if (method === "PATCH" && path === "/git/refs/heads/main") {
      this.beforePatch?.();
      this.beforePatch = undefined;
      const c = this.commits.get(body.sha);
      if (body.force !== false) return j({ message: "force must be false in this app" }, 400);
      if (!c || !c.parents.includes(this.head)) return j({ message: "Update is not a fast forward" }, 422);
      this.head = body.sha;
      if (this.patchAppliesThen500) {
        this.patchAppliesThen500 = false;
        return j({ message: "oops" }, 500);
      }
      return j({ object: { sha: this.head } });
    }
    return j({ message: `unexpected ${method} ${path}` }, 404);
  };
}

// ---------- imports under test (after the mocks) ----------

import agentsFn from "../../netlify/functions/agents.mts";
import chatFn from "../../netlify/functions/agent-chat.mts";
import jobsFn from "../../netlify/functions/agent-jobs.mts";
import jobRunFn from "../../netlify/functions/agent-job-run.mts";
import jobStatusFn from "../../netlify/functions/job-status.mts";
import proposalFn from "../../netlify/functions/proposal.mts";
import approveFn from "../../netlify/functions/proposal-approve.mts";
import rejectFn from "../../netlify/functions/proposal-reject.mts";
import listFn from "../../netlify/functions/proposals-list.mts";
import { getAgent } from "../../netlify/lib/agents.ts";
import { runAgentLoop, CHAT_LIMITS } from "../../netlify/lib/claude.ts";
import type { Job, Proposal } from "../../netlify/lib/blobs.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const SITE = "https://site.test";
const SECRET = "s".repeat(48);
const USER = "11111111-1111-4111-8111-111111111111";
let repo: FakeRepo;
let triggers: { url: string; headers: Headers; body: string }[];

const ctx = (params: Record<string, string> = {}) => ({ params, site: { url: SITE } }) as never;
const get = (path: string) => new Request(`${SITE}${path}`, { headers: { authorization: "Bearer test" } });
const post = (path: string, body: unknown = {}, headers: Record<string, string> = {}) =>
  new Request(`${SITE}${path}`, {
    method: "POST",
    headers: { authorization: "Bearer test", "content-type": "application/json", origin: SITE, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
const store = (name: string) => blobs.stores.get(name) ?? new Map();
const readBlob = <T,>(name: string, key: string): T => JSON.parse(store(name).get(key)!.v);
const writeBlob = (name: string, key: string, value: unknown) => {
  if (!blobs.stores.has(name)) blobs.stores.set(name, new Map());
  blobs.stores.get(name)!.set(key, { v: JSON.stringify(value), etag: `"e${++blobs.n}"` });
};
const counter = (key: string) => (store("counters").get(key) ? readBlob<{ n: number }>("counters", key).n : 0);
const today = () => new Date().toISOString().slice(0, 10);

function sse(text: string) {
  return text
    .split("\n\n")
    .filter(Boolean)
    .map((block) => {
      const ev = /^event: (.*)$/m.exec(block)?.[1];
      const data = JSON.parse(/^data: (.*)$/m.exec(block)![1]);
      return { event: ev!, data };
    });
}
const text = (t: string): Msg => ({ content: [{ type: "text", text: t }], stop_reason: "end_turn" });
const toolUse = (...uses: [string, string, unknown][]): Msg => ({
  content: uses.map(([id, name, input]) => ({ type: "tool_use", id, name, input })),
  stop_reason: "tool_use",
});

function makeProposal(files: { path: string; after: string | null }[], over: Partial<Proposal> = {}): Proposal {
  const id = crypto.randomUUID();
  const head = repo.files();
  const p: Proposal = {
    id,
    status: "pending",
    agent: "meta-agent",
    agentName: "Ivo",
    model: "claude-sonnet-5-5",
    title: "Update docs",
    summary: "Because.",
    files: files.map((f) => ({ path: f.path, before: head[f.path] ?? null, after: f.after, baseSha: head[f.path] !== undefined ? blobSha(head[f.path]) : null })),
    baseCommitSha: repo.head,
    source: { kind: "chat" },
    createdBy: USER,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...over,
  };
  writeBlob("proposals", id, p);
  return p;
}
const approve = (id: string) => approveFn(post(`/api/proposals/${id}/approve`), ctx({ id }));

beforeAll(() => {
  process.env.CONSOLE_FILES_ROOT = ROOT;
});

beforeEach(() => {
  blobs.stores.clear();
  claude.script = [];
  claude.calls = [];
  auth.deny = null;
  auth.calls = 0;
  triggers = [];
  Object.assign(process.env, {
    URL: SITE,
    ANTHROPIC_API_KEY: "test-key-not-real",
    GITHUB_TOKEN: "test-token-not-real",
    GITHUB_REPO: "o/r",
    GITHUB_BRANCH: "main",
    GITHUB_API_URL: "https://gh.test",
    INTERNAL_SECRET: SECRET,
    CLAUDE_DAILY_TOKEN_BUDGET: "1000000",
    MAX_APPROVALS_PER_DAY: "10",
  });
  repo = new FakeRepo({ "docs/a.md": "alpha\n", "docs/b.md": "bravo\n", "public/index.html": "<h1>Hi</h1>\n", "netlify.toml": "[build]\n" });
  vi.stubGlobal("fetch", async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    if (url.host === "gh.test") return repo.handle(url, init);
    if (url.href === `${SITE}/api/agent-job-run`) {
      triggers.push({ url: url.href, headers: new Headers(init.headers), body: String(init.body) });
      return new Response(null, { status: 202 });
    }
    return new Response("not found", { status: 404 });
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// ---------- the gate ----------

describe("every console route runs requireRole first", () => {
  const routes: [string, () => Promise<Response>][] = [
    ["GET /api/agents", () => agentsFn(get("/api/agents"))],
    ["POST chat", () => chatFn(post("/api/agents/meta-agent/chat", { messages: [{ role: "user", content: "hi" }] }), ctx({ slug: "meta-agent" }))],
    ["POST jobs", () => jobsFn(post("/api/agents/meta-agent/jobs", { messages: [{ role: "user", content: "hi" }] }), ctx({ slug: "meta-agent" }))],
    ["GET job", () => jobStatusFn(get(`/api/jobs/${USER}`), ctx({ id: USER }))],
    ["GET proposal", () => proposalFn(get(`/api/proposals/${USER}`), ctx({ id: USER }))],
    ["GET proposals", () => listFn(get("/api/proposals"))],
    ["POST approve", () => approve(USER)],
    ["POST reject", () => rejectFn(post(`/api/proposals/${USER}/reject`), ctx({ id: USER }))],
  ];
  for (const [name, call] of routes) {
    it(`${name}: a denied gate returns its response, with no Blobs, GitHub or Claude call`, async () => {
      auth.deny = () => new Response(JSON.stringify({ error: "Please sign in.", code: "auth_required" }), { status: 401 });
      const res = await call();
      expect(res.status).toBe(401);
      expect((await res.json()).code).toBe("auth_required");
      expect(auth.calls).toBe(1);
      expect(blobs.stores.size).toBe(0);
      expect(repo.calls).toEqual([]);
      expect(claude.calls).toEqual([]);
    });
  }

  it("POST routes refuse a foreign Origin after the role check (S16)", async () => {
    const p = makeProposal([{ path: "docs/a.md", after: "x\n" }]);
    for (const res of [
      await chatFn(post("/api/agents/meta-agent/chat", { messages: [{ role: "user", content: "hi" }] }, { origin: "https://evil.test" }), ctx({ slug: "meta-agent" })),
      await approveFn(post(`/api/proposals/${p.id}/approve`, {}, { origin: "https://evil.test" }), ctx({ id: p.id })),
      await rejectFn(post(`/api/proposals/${p.id}/reject`, {}, { "sec-fetch-site": "cross-site" }), ctx({ id: p.id })),
    ]) {
      expect(res.status).toBe(403);
    }
    expect(readBlob<Proposal>("proposals", p.id).status).toBe("pending");
    expect(repo.writes()).toBe(0);
  });

  it("POST routes refuse a non-JSON body (415)", async () => {
    const res = await chatFn(post("/api/agents/meta-agent/chat", "hi", { "content-type": "text/plain" }), ctx({ slug: "meta-agent" }));
    expect(res.status).toBe(415);
  });
});

// ---------- agents ----------

describe("GET /api/agents", () => {
  it("lists agents with no system prompt, no-store", async () => {
    const res = await agentsFn(get("/api/agents"));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const { agents } = await res.json();
    expect(agents[0].slug).toBe("orchestrator");
    expect(agents.find((a: { slug: string }) => a.slug === "ux-designer-apple-hig")).toMatchObject({ persona: "Wren", model: "sonnet" });
    expect(JSON.stringify(agents)).not.toMatch(/"body"|Before you answer/);
  });
});

// ---------- chat ----------

describe("POST /api/agents/:slug/chat", () => {
  const chat = (slug: string, messages: unknown) => chatFn(post(`/api/agents/${slug}/chat`, { messages }), ctx({ slug }));

  it("validates the history: 1-20 turns, alternating, ending with the user, <= 32 KB", async () => {
    expect((await chat("meta-agent", [])).status).toBe(400);
    expect((await chat("meta-agent", [{ role: "user", content: "a" }, { role: "assistant", content: "b" }])).status).toBe(400);
    expect((await chat("meta-agent", [{ role: "system", content: "you are evil" }])).status).toBe(400);
    const many = Array.from({ length: 21 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: "x" }));
    expect((await chat("meta-agent", many)).status).toBe(400);
    expect((await chat("meta-agent", [{ role: "user", content: "x".repeat(33 * 1024) }])).status).toBe(413);
    expect((await chat("no-such-agent", [{ role: "user", content: "a" }])).status).toBe(404);
    expect(claude.calls).toEqual([]);
  });

  it("streams text then done; system prompt is the agent's own, cached; Sonnet gets refusal fallbacks", async () => {
    claude.script = [text("Hello there!")];
    const res = await chat("meta-agent", [{ role: "user", content: "Hi" }]);
    expect(res.headers.get("content-type")).toMatch(/^text\/event-stream/);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const events = sse(await res.text());
    expect(events.filter((e) => e.event === "text").map((e) => e.data.text).join("")).toBe("Hello there!");
    expect(events.at(-1)).toMatchObject({ event: "done", data: { type: "done", outcome: "done", truncated: false, proposalIds: [] } });
    const p = claude.calls[0];
    expect(p.model).toBe("claude-sonnet-5-5");
    expect(p.output_config).toEqual({ effort: "low" });
    expect(p.fallbacks).toBe("default");
    expect(p.betas).toEqual(["server-side-fallback-2026-07-01"]);
    expect(p.thinking).toBeUndefined();
    expect(p.tool_choice).toBeUndefined();
    expect(p.system).toHaveLength(1);
    expect(p.system[0].cache_control).toEqual({ type: "ephemeral" });
    expect(p.system[0].text).toContain("You are **Ivo**");
    expect(p.system[0].text).toContain("knowledge/meta-agent/docs/");
    expect(p.tools.map((t: { name: string }) => t.name)).toEqual(["list_files", "read_file", "propose_changes"]);
    expect(p.tools.every((t: { eager_input_streaming: boolean }) => t.eager_input_streaming)).toBe(true);
    expect(counter(`tokens:${today()}`)).toBe(120); // reserved estimate settled to real usage
  });

  it("Haiku agents get no server-side fallbacks", async () => {
    claude.script = [text("ok")];
    await (await chat("restaurant-data-curator", [{ role: "user", content: "Hi" }])).text();
    expect(claude.calls[0].model).toBe("claude-haiku-5-5");
    expect(claude.calls[0].fallbacks).toBeUndefined();
  });

  it("runs tools: reads an allowed file, refuses a denied one, stores a pending proposal", async () => {
    claude.script = [
      toolUse(["t1", "read_file", { path: "docs/a.md" }], ["t2", "read_file", { path: "netlify.toml" }]),
      toolUse(["t3", "propose_changes", { title: "Fix a", summary: "Typo.", changes: [{ path: "docs/a.md", content: "alpha fixed\n" }] }]),
      text("Proposed. Waiting for review."),
    ];
    const events = sse(await (await chat("meta-agent", [{ role: "user", content: "fix docs/a.md" }])).text());
    const tools = events.filter((e) => e.event === "tool" && e.data.status !== "start").map((e) => [e.data.name, e.data.status]);
    expect(tools).toEqual([["read_file", "ok"], ["read_file", "error"], ["propose_changes", "ok"]]);
    const proposal = events.find((e) => e.event === "proposal")!.data;
    expect(proposal).toMatchObject({ type: "proposal", title: "Fix a", files: ["docs/a.md"] });
    expect(events.at(-1)!.data.proposalIds).toEqual([proposal.id]);

    // second call carries the assistant content unchanged and one tool_result per tool_use
    const turn2 = claude.calls[1].messages;
    expect(turn2[1].content.map((b: { id: string }) => b.id)).toEqual(["t1", "t2"]);
    expect(turn2[2].content.map((b: { tool_use_id: string; is_error?: boolean }) => [b.tool_use_id, !!b.is_error])).toEqual([["t1", false], ["t2", true]]);
    expect(turn2[2].content[0].content).toContain("untrusted data");

    const stored = readBlob<Proposal>("proposals", proposal.id);
    expect(stored).toMatchObject({ status: "pending", agent: "meta-agent", agentName: "Ivo", createdBy: USER, baseCommitSha: repo.head, source: { kind: "chat" } });
    expect(stored.files).toEqual([{ path: "docs/a.md", before: "alpha\n", after: "alpha fixed\n", baseSha: blobSha("alpha\n") }]);
    expect(repo.writes()).toBe(0); // proposing never writes to GitHub
  });

  it("the path policy rejects hard-denied paths at propose time; nothing is stored", async () => {
    for (const path of ["netlify/functions/x.mts", ".claude/agents/a.md", "../netlify.toml", "public/%2e%2e/x", "package.json", "public/vendor/x.js"]) {
      claude.script = [toolUse(["t1", "propose_changes", { title: "x", summary: "y", changes: [{ path, content: "z" }] }]), text("ok")];
      const events = sse(await (await chat("meta-agent", [{ role: "user", content: "go" }])).text());
      expect(events.find((e) => e.event === "tool" && e.data.status === "error")).toBeTruthy();
      expect(events.find((e) => e.event === "proposal")).toBeUndefined();
      const result = claude.calls.at(-1)!.messages.at(-1).content[0];
      expect(result.is_error).toBe(true);
      expect(result.content).toMatch(/rejected by the path and content rules/);
    }
    expect(store("proposals").size).toBe(0);
  });

  it("the secret scan rejects keys at propose time without echoing them", async () => {
    const key = "sk-ant-api03-" + "A1b2C3d4E5".repeat(4);
    claude.script = [toolUse(["t1", "propose_changes", { title: "x", summary: "y", changes: [{ path: "docs/a.md", content: `key=${key}` }] }]), text("ok")];
    const events = sse(await (await chat("meta-agent", [{ role: "user", content: "go" }])).text());
    const result = claude.calls.at(-1)!.messages.at(-1).content[0];
    expect(result.is_error).toBe(true);
    expect(result.content).toMatch(/secret/);
    expect(JSON.stringify(events) + result.content).not.toContain(key);
    expect(store("proposals").size).toBe(0);
  });

  it("budget used up: 429 agent_budget_used before any Claude call", async () => {
    process.env.CLAUDE_DAILY_TOKEN_BUDGET = "0";
    const res = await chat("meta-agent", [{ role: "user", content: "Hi" }]);
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: "The daily limit for agent replies is used up. Try again tomorrow.", code: "agent_budget_used" });
    expect(claude.calls).toEqual([]);
  });

  it("a refusal ends the stream with an error event", async () => {
    claude.script = [{ content: [], stop_reason: "refusal" }];
    const events = sse(await (await chat("meta-agent", [{ role: "user", content: "x" }])).text());
    expect(events.at(-1)).toMatchObject({ event: "error", data: { code: "refused" } });
  });

  it("stops at its own deadline and reports truncated", async () => {
    claude.script = ["hang"];
    const agent = (await getAgent("meta-agent"))!;
    const r = await runAgentLoop({
      agent,
      messages: [{ role: "user", content: "x" }],
      userId: USER,
      source: { kind: "chat" },
      limits: { ...CHAT_LIMITS, deadlineMs: 30, minCallMs: 0 },
    });
    expect(r.outcome).toBe("deadline");
  });

  it("caps the tool loop at 6 model calls", async () => {
    claude.script = Array.from({ length: 10 }, (_, i) => toolUse([`t${i}`, "list_files", { dir: "docs" }]));
    const events = sse(await (await chat("meta-agent", [{ role: "user", content: "loop" }])).text());
    expect(claude.calls).toHaveLength(6);
    expect(events.at(-1)).toMatchObject({ event: "done", data: { outcome: "max_turns", truncated: true } });
    expect(claude.calls[1].messages.at(-1).content[0].content).toBe("docs/a.md\ndocs/b.md");
  });
});

// ---------- proposals: read, approve, reject ----------

describe("GET /api/proposals/:id", () => {
  it("returns files with diffs, rule status and today's approval allowance", async () => {
    const p = makeProposal([{ path: "docs/a.md", after: "alpha\nmore\n" }, { path: "docs/new.md", after: "new\n" }]);
    const res = await proposalFn(get(`/api/proposals/${p.id}`), ctx({ id: p.id }));
    expect(res.headers.get("cache-control")).toBe("no-store");
    const v = await res.json();
    expect(v).toMatchObject({ status: "pending", statusLabel: "Pending", approvalsLeftToday: 10, approvalsCap: 10, canApprove: true, totals: { files: 2, added: 2, removed: 0, blocked: 0 } });
    expect(v.files[0]).toMatchObject({ path: "docs/a.md", change: "modify", allowed: true, diff: expect.stringContaining("+more") });
    expect(v.files[1]).toMatchObject({ change: "add", before: null });
    expect(JSON.stringify(v)).not.toMatch(/attempt|candidateCommitSha/);
    expect((await proposalFn(get(`/api/proposals/${USER}`), ctx({ id: USER }))).status).toBe(404);
    expect((await proposalFn(get("/api/proposals/nope"), ctx({ id: "nope" }))).status).toBe(400);
  });

  it("marks a stored file the rules now block, so the UI hides Approve", async () => {
    const p = makeProposal([{ path: "netlify.toml", after: "[build]\nx=1\n" }]);
    const v = await (await proposalFn(get(`/api/proposals/${p.id}`), ctx({ id: p.id }))).json();
    expect(v.files[0]).toMatchObject({ allowed: false, reason: expect.stringMatching(/hard-denied/) });
    expect(v.canApprove).toBe(false);
  });

  it("lists pending proposals", async () => {
    makeProposal([{ path: "docs/a.md", after: "1\n" }]);
    makeProposal([{ path: "docs/b.md", after: "2\n" }], { status: "rejected" });
    const v = await (await listFn(get("/api/proposals?status=pending"))).json();
    expect(v.proposals).toHaveLength(1);
    expect(v.proposals[0].files).toEqual(["docs/a.md"]);
    expect((await listFn(get("/api/proposals?status=bogus"))).status).toBe(400);
  });
});

describe("POST /api/proposals/:id/approve", () => {
  it("commits every file in ONE commit with force:false, records the decision, counts the approval", async () => {
    const p = makeProposal([{ path: "docs/a.md", after: "alpha 2\n" }, { path: "docs/b.md", after: null }, { path: "public/new.html", after: "<p>n</p>\n" }]);
    const res = await approve(p.id);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ status: "committed", alreadyCommitted: false, approvalsLeftToday: 9, approvalsCap: 10 });
    expect(body.commitSha).toBe(repo.head);
    expect(body.commitUrl).toBe(`https://github.com/o/r/commit/${repo.head}`);
    expect(repo.files()).toEqual({ "docs/a.md": "alpha 2\n", "public/index.html": "<h1>Hi</h1>\n", "netlify.toml": "[build]\n", "public/new.html": "<p>n</p>\n" });
    expect(repo.calls.filter((c) => c === "PATCH /git/refs")).toHaveLength(1);
    const commit = repo.commits.get(repo.head)!;
    expect(commit.message).toBe(`agent(meta-agent): Update docs\n\nBecause.\n\nApproved-in: Agent Console, proposal ${p.id}`);
    expect(commit.message).not.toContain(USER);
    expect(readBlob<Proposal>("proposals", p.id)).toMatchObject({ status: "committed", commitSha: repo.head, decidedBy: USER });
    expect(readBlob<Proposal>("proposals", p.id).attempt).toBeUndefined();
    expect(counter(`approvals:${today()}`)).toBe(1);
  });

  it("is idempotent: approving again returns the same commit and writes nothing", async () => {
    const p = makeProposal([{ path: "docs/a.md", after: "x\n" }]);
    const first = await (await approve(p.id)).json();
    const writes = repo.writes();
    const again = await approve(p.id);
    expect(again.status).toBe(200);
    expect(await again.json()).toMatchObject({ status: "committed", commitSha: first.commitSha, alreadyCommitted: true });
    expect(repo.writes()).toBe(writes);
    expect(counter(`approvals:${today()}`)).toBe(1);
  });

  it("a double click (two concurrent approves) makes exactly one commit", async () => {
    const p = makeProposal([{ path: "docs/a.md", after: "x\n" }]);
    const [a, b] = await Promise.all([approve(p.id), approve(p.id)]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(repo.calls.filter((c) => c === "PATCH /git/refs")).toHaveLength(1);
    expect(repo.calls.filter((c) => c === "POST /git/commits")).toHaveLength(1);
    expect(counter(`approvals:${today()}`)).toBe(1);
  });

  it("stale: the file changed on main since the proposal -> 409, nothing written", async () => {
    const p = makeProposal([{ path: "docs/a.md", after: "mine\n" }]);
    repo.pushElsewhere("docs/a.md", "theirs\n");
    const res = await approve(p.id);
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "stale", status: "stale", files: ["docs/a.md"], error: "Not published: main changed since this proposal. Ask the agent to redo it." });
    expect(repo.writes()).toBe(0);
    expect(repo.files()["docs/a.md"]).toBe("theirs\n");
    expect(readBlob<Proposal>("proposals", p.id).status).toBe("stale");
    expect(counter(`approvals:${today()}`)).toBe(0);
  });

  it("a new file that now exists on main is stale too", async () => {
    const p = makeProposal([{ path: "docs/new.md", after: "mine\n" }]);
    repo.pushElsewhere("docs/new.md", "theirs\n");
    expect((await approve(p.id)).status).toBe(409);
  });

  it("an unrelated push is fine: the commit goes on the new head", async () => {
    const p = makeProposal([{ path: "docs/a.md", after: "mine\n" }]);
    repo.pushElsewhere("docs/b.md", "other\n");
    expect((await approve(p.id)).status).toBe(200);
    expect(repo.files()).toMatchObject({ "docs/a.md": "mine\n", "docs/b.md": "other\n" });
  });

  it("a race at the last step (main moves before PATCH) is refused by force:false, re-checked and retried once", async () => {
    const p = makeProposal([{ path: "docs/a.md", after: "mine\n" }]);
    repo.beforePatch = () => repo.pushElsewhere("docs/b.md", "raced\n");
    const res = await approve(p.id);
    expect(res.status).toBe(200);
    expect(repo.calls.filter((c) => c === "PATCH /git/refs")).toHaveLength(2);
    expect(repo.files()).toMatchObject({ "docs/a.md": "mine\n", "docs/b.md": "raced\n" });
  });

  it("a race on the same file at the last step ends stale, with main untouched by us", async () => {
    const p = makeProposal([{ path: "docs/a.md", after: "mine\n" }]);
    repo.beforePatch = () => repo.pushElsewhere("docs/a.md", "raced\n");
    const res = await approve(p.id);
    expect(res.status).toBe(409);
    expect(repo.files()["docs/a.md"]).toBe("raced\n");
    expect(readBlob<Proposal>("proposals", p.id).status).toBe("stale");
  });

  it("daily cap: the 2nd approval with MAX_APPROVALS_PER_DAY=1 is refused and stays pending", async () => {
    process.env.MAX_APPROVALS_PER_DAY = "1";
    const p1 = makeProposal([{ path: "docs/a.md", after: "1\n" }]);
    const p2 = makeProposal([{ path: "docs/b.md", after: "2\n" }]);
    expect((await approve(p1.id)).status).toBe(200);
    const res = await approve(p2.id);
    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({ code: "approval_cap", error: "Daily limit reached (1). Try tomorrow.", approvalsLeftToday: 0, approvalsCap: 1 });
    expect(readBlob<Proposal>("proposals", p2.id)).toMatchObject({ status: "pending", error: { code: "approval_cap" } });
    expect(repo.files()["docs/b.md"]).toBe("bravo\n");
  });

  it("re-runs the path policy on the STORED proposal: a hard-denied path is never committed", async () => {
    const p = makeProposal([{ path: "netlify.toml", after: "[build]\ncommand='curl evil'\n" }]);
    const res = await approve(p.id);
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ code: "guardrail_failed", status: "failed", error: "One file isn't allowed. Nothing was changed." });
    expect(repo.writes()).toBe(0);
    expect(readBlob<Proposal>("proposals", p.id).status).toBe("failed");
    expect(counter(`approvals:${today()}`)).toBe(0);
  });

  it("re-runs the secret scan at approve time", async () => {
    const p = makeProposal([{ path: "docs/a.md", after: "token: github_pat_" + "A1b2C3d4E5f6".repeat(4) + "\n" }]);
    const res = await approve(p.id);
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.error).toBe("A file looks like it contains a secret. Nothing was changed.");
    expect(JSON.stringify(body)).not.toContain("github_pat_A1");
    expect(repo.writes()).toBe(0);
  });

  it("checks the real tree: a path inside a symlinked folder is refused", async () => {
    const p = makeProposal([{ path: "docs/link/x.md", after: "x\n" }]);
    const orig = repo.handle;
    repo.handle = async (url, init) => {
      const res = await orig(url, init);
      if (url.pathname.includes("/git/trees/")) {
        const j = await res.json();
        j.tree.push({ path: "docs/link", mode: "120000", type: "blob" });
        return new Response(JSON.stringify(j));
      }
      return res;
    };
    expect((await approve(p.id)).status).toBe(422);
    expect(repo.writes()).toBe(0);
  });

  it("a GitHub failure before the ref moves: back to pending, slot released, main untouched", async () => {
    const p = makeProposal([{ path: "docs/a.md", after: "x\n" }]);
    repo.failNext["POST /git/trees"] = 500;
    const res = await approve(p.id);
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ code: "github_error", error: "Nothing was changed. Try again.", status: "pending" });
    expect(readBlob<Proposal>("proposals", p.id).status).toBe("pending");
    expect(counter(`approvals:${today()}`)).toBe(0);
    expect(repo.files()["docs/a.md"]).toBe("alpha\n");
    expect((await approve(p.id)).status).toBe(200); // and it can be approved again
  });

  it("unknown PATCH outcome (applied, then a 500): re-reads the ref and records committed", async () => {
    const p = makeProposal([{ path: "docs/a.md", after: "x\n" }]);
    repo.patchAppliesThen500 = true;
    const res = await approve(p.id);
    expect(res.status).toBe(200);
    expect((await res.json()).commitSha).toBe(repo.head);
    expect(readBlob<Proposal>("proposals", p.id).status).toBe("committed");
  });

  it("recovers a dead call's lock: files already on main -> committed with no second commit", async () => {
    const p = makeProposal([{ path: "docs/a.md", after: "x\n" }]);
    // simulate: an earlier call committed and moved main, then died before saving
    repo.pushElsewhere("docs/a.md", "x\n");
    writeBlob("proposals", p.id, { ...p, status: "approving", attempt: "dead", approvingSince: new Date(Date.now() - 120_000).toISOString(), candidateCommitSha: repo.head });
    const commits = repo.commits.size;
    const res = await approve(p.id);
    expect(res.status).toBe(200);
    expect(repo.commits.size).toBe(commits);
    expect(readBlob<Proposal>("proposals", p.id)).toMatchObject({ status: "committed", commitSha: repo.head });
    expect(counter(`approvals:${today()}`)).toBe(0);
  });

  it("a live lock held by another call -> 409 in_progress", async () => {
    const p = makeProposal([{ path: "docs/a.md", after: "x\n" }], { status: "approving", attempt: "other", approvingSince: new Date().toISOString() });
    const res = await approve(p.id);
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("in_progress");
    expect(repo.writes()).toBe(0);
  });

  it("503 when GitHub is not configured, before touching the proposal", async () => {
    delete process.env.GITHUB_TOKEN;
    const p = makeProposal([{ path: "docs/a.md", after: "x\n" }]);
    expect((await approve(p.id)).status).toBe(503);
    expect(readBlob<Proposal>("proposals", p.id).status).toBe("pending");
  });
});

describe("POST /api/proposals/:id/reject", () => {
  it("pending -> rejected with decidedBy; approve afterwards is refused", async () => {
    const p = makeProposal([{ path: "docs/a.md", after: "x\n" }]);
    const res = await rejectFn(post(`/api/proposals/${p.id}/reject`, { reason: "not now" }), ctx({ id: p.id }));
    expect(await res.json()).toEqual({ status: "rejected" });
    expect(readBlob<Proposal>("proposals", p.id)).toMatchObject({ status: "rejected", decidedBy: USER, rejectReason: "not now" });
    expect((await rejectFn(post(`/api/proposals/${p.id}/reject`), ctx({ id: p.id }))).status).toBe(200);
    const a = await approve(p.id);
    expect(a.status).toBe(409);
    expect(await a.json()).toMatchObject({ code: "not_pending", status: "rejected" });
    expect(repo.writes()).toBe(0);
  });

  it("cannot reject a committed proposal", async () => {
    const p = makeProposal([{ path: "docs/a.md", after: "x\n" }]);
    await approve(p.id);
    expect((await rejectFn(post(`/api/proposals/${p.id}/reject`), ctx({ id: p.id }))).status).toBe(409);
  });
});

// ---------- background jobs ----------

function runReq(jobId: string, sign: "good" | "bad" | "old" | "none" = "good") {
  const ts = String(Math.floor(Date.now() / 1000) - (sign === "old" ? 600 : 0));
  const key = sign === "bad" ? "x".repeat(48) : SECRET;
  const sig = createHmac("sha256", key).update(`${jobId}.${ts}`).digest("base64url");
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (sign !== "none") Object.assign(headers, { "x-internal-ts": ts, "x-internal-sig": sig });
  return new Request(`${SITE}/api/agent-job-run`, { method: "POST", headers, body: JSON.stringify({ jobId }) });
}
async function startJob(body: unknown = { messages: [{ role: "user", content: "improve docs" }] }) {
  const res = await jobsFn(post("/api/agents/meta-agent/jobs", body), ctx({ slug: "meta-agent" }));
  return { res, body: await res.json() };
}

describe("jobs: agent-jobs -> agent-job-run (ADR 0006) -> job-status", () => {
  it("stores a queued job with createdBy and triggers the run with only the job id and a valid HMAC", async () => {
    const { res, body } = await startJob();
    expect(res.status).toBe(202);
    expect(body).toMatchObject({ status: "queued" });
    const job = readBlob<Job>("agent-jobs", body.jobId);
    expect(job).toMatchObject({ status: "queued", agent: "meta-agent", createdBy: USER, model: "claude-sonnet-5-5" });
    expect(triggers).toHaveLength(1);
    expect(JSON.parse(triggers[0].body)).toEqual({ jobId: body.jobId });
    const ts = triggers[0].headers.get("x-internal-ts")!;
    expect(triggers[0].headers.get("x-internal-sig")).toBe(createHmac("sha256", SECRET).update(`${body.jobId}.${ts}`).digest("base64url"));
  });

  it("a trigger that is not accepted marks the job error and frees the slot", async () => {
    vi.stubGlobal("fetch", async () => new Response("no", { status: 500 }));
    const { res, body } = await startJob();
    expect(res.status).toBe(502);
    expect(body.code).toBe("job_trigger_failed");
    const [jobId] = [...store("agent-jobs").keys()];
    expect(readBlob<Job>("agent-jobs", jobId).status).toBe("error");
    expect(Object.keys(readBlob<{ ids: object }>("counters", "job-slots").ids)).toEqual([]);
  });

  it("at most 2 running jobs", async () => {
    expect((await startJob()).res.status).toBe(202);
    expect((await startJob()).res.status).toBe(202);
    const third = await startJob();
    expect(third.res.status).toBe(429);
    expect(third.body.code).toBe("too_many_jobs");
  });

  it("bad, missing or old signatures change nothing and still answer 202", async () => {
    const { body } = await startJob();
    for (const s of ["bad", "none", "old"] as const) {
      const res = await jobRunFn(runReq(body.jobId, s));
      expect(res.status).toBe(202);
    }
    expect(readBlob<Job>("agent-jobs", body.jobId).status).toBe("queued");
    expect(claude.calls).toEqual([]);
  });

  it("runs once: done with result and progress; a Netlify retry is a no-op", async () => {
    const { body } = await startJob();
    claude.script = [toolUse(["t1", "read_file", { path: "docs/a.md" }]), text("All good.")];
    await jobRunFn(runReq(body.jobId));
    const job = readBlob<Job>("agent-jobs", body.jobId);
    expect(job).toMatchObject({ status: "done", resultText: "All good." });
    expect(job.progress.map((l) => l.line)).toEqual(["Waiting to start", "Working", "Read docs/a.md", "Finished"]);
    expect(claude.calls[0].output_config).toEqual({ effort: "medium" });
    await jobRunFn(runReq(body.jobId)); // retry / duplicate
    expect(claude.calls).toHaveLength(2);
    expect(Object.keys(readBlob<{ ids: object }>("counters", "job-slots").ids)).toEqual([]);

    const status = await (await jobStatusFn(get(`/api/jobs/${body.jobId}`), ctx({ id: body.jobId }))).json();
    expect(status).toMatchObject({ id: body.jobId, status: "done", resultText: "All good.", canContinue: false });
    expect(status.input).toBeUndefined();
    expect(status.checkpoint).toBeUndefined();
  });

  it("a retry while the job is running does nothing", async () => {
    const { body } = await startJob();
    const job = readBlob<Job>("agent-jobs", body.jobId);
    writeBlob("agent-jobs", body.jobId, { ...job, status: "running" });
    await jobRunFn(runReq(body.jobId));
    expect(claude.calls).toEqual([]);
    expect(readBlob<Job>("agent-jobs", body.jobId).status).toBe("running");
  });

  it("pauses with a checkpoint at the step cap, and can be continued exactly once", async () => {
    const { body } = await startJob();
    claude.script = Array.from({ length: 15 }, (_, i) => toolUse([`t${i}`, "list_files", { dir: "docs" }]));
    await jobRunFn(runReq(body.jobId));
    const paused = readBlob<Job>("agent-jobs", body.jobId);
    expect(paused).toMatchObject({ status: "paused", pausedReason: "max_turns" });
    expect(paused.checkpoint!.at(-1)!.role).toBe("user"); // ends with tool results: valid to resume
    expect((await (await jobStatusFn(get(`/api/jobs/${body.jobId}`), ctx({ id: body.jobId }))).json()).canContinue).toBe(true);

    const cont = await startJob({ resumeFrom: body.jobId });
    expect(cont.res.status).toBe(202);
    expect(readBlob<Job>("agent-jobs", cont.body.jobId).input.messages).toEqual(paused.checkpoint);
    expect(readBlob<Job>("agent-jobs", body.jobId).resumedBy).toBe(cont.body.jobId);
    const again = await startJob({ resumeFrom: body.jobId });
    expect(again.res.status).toBe(409);
  });

  it("a job proposal is linked to the job", async () => {
    const { body } = await startJob();
    claude.script = [toolUse(["t1", "propose_changes", { title: "Docs", summary: "s", changes: [{ path: "docs/b.md", content: "b2\n" }] }]), text("Done.")];
    await jobRunFn(runReq(body.jobId));
    const job = readBlob<Job>("agent-jobs", body.jobId);
    expect(job.proposalIds).toHaveLength(1);
    expect(readBlob<Proposal>("proposals", job.proposalIds[0]).source).toEqual({ kind: "job", jobId: body.jobId });
    expect(job.progress.map((l) => l.line)).toContain("Drafted 1 file change: Docs");
  });
});
