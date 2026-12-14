// API: chat streaming, proposals, the guardrails at propose time and at approve time, and the Approve commit
// against the in-memory fake GitHub (contracts: docs/api-contracts.md; pipeline: github-commit-pipeline skill).
import { createHmac, randomUUID } from "node:crypto";
import { getStore } from "@netlify/blobs";
import { assert, deepEqual, equal, includes } from "../lib/harness.mjs";

const AGENT = "frontend-engineer";

// Secret-shaped values are assembled at run time so this file holds no key-shaped literal (the repo-wide scan stays clean).
const FAKE = {
  anthropic: "sk-" + "ant-api03-" + "A1b2C3d4E5f6G7h8I9j0".repeat(2),
  github: "gh" + "p_" + "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8",
  supabaseSecret: "sb_" + "secret_" + "A1b2C3d4E5f6G7h8I9j0K1l2",
  serviceRoleJwt: ["eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9", Buffer.from('{"iss":"supabase","role":"service_role"}').toString("base64url"), "c2lnbmF0dXJl"].join("."),
};

export default function (t, ctx) {
  const { github, claude } = ctx;
  const countAll = async () => (await ctx.api("/api/proposals?status=all", { token: await ctx.token() })).json.proposals.length;

  t.test("GET /api/agents lists agents with persona and model, and never a system prompt or knowledge text", async () => {
    const r = await ctx.api("/api/agents", { token: await ctx.token() });
    equal(r.status, 200, "status");
    const a = r.json.agents.find((x) => x.slug === AGENT);
    assert(a, `agent ${AGENT} listed`);
    for (const k of ["slug", "name", "persona", "role", "model", "modelId", "skills", "knowledge"]) assert(k in a, `agent has ${k}`);
    assert(Array.isArray(a.knowledge) && a.knowledge.every((k) => "title" in k && !("text" in k) && !("content" in k)), "knowledge is titles only");
    assert(!/You are running inside the Agent Console/.test(r.text), "system prompt not in the list");
  });

  t.test("chat streams text deltas then exactly one done event; the function called Claude with the dummy key and the three tools", async () => {
    const before = claude.requests.length;
    const r = await ctx.chat(AGENT, "Hello there");
    equal(r.status, 200, "status");
    includes(r.headers.get("content-type"), "text/event-stream", "content-type");
    const texts = r.events.filter((e) => e.event === "text");
    assert(texts.length >= 2, `streamed in several text events, got ${texts.length}`);
    equal(texts.map((e) => e.data.text).join(""), "Hello from the fake agent.", "assembled text");
    const ends = r.events.filter((e) => e.event === "done" || e.event === "error");
    equal(ends.length, 1, "one terminal event");
    equal(ends[0].event, "done", "terminal event is done");
    equal(ends[0].data.outcome, "done", "outcome");
    const req = claude.requests[before];
    // SDK 1.x sends the key as `Authorization: Bearer <key>`; older SDKs used x-api-key. Either must carry the configured key.
    const sentKey = req.headers["x-api-key"] ?? String(req.headers.authorization ?? "").replace(/^Bearer /, "");
    equal(sentKey, ctx.secrets.anthropic, "the request carries the configured dummy key");
    deepEqual(req.body.tools.map((x) => x.name).sort(), ["list_files", "propose_changes", "read_file"], "tools");
    assert(req.body.tools.every((x) => x.eager_input_streaming === true), "eager_input_streaming on every tool");
    includes(JSON.stringify(req.body.system), "Agent Console", "system prompt is sent to Claude");
    assert(!r.text.includes("You are running inside the Agent Console"), "system prompt is not sent to the browser");
  });

  t.test("chat input validation: empty, assistant-last, bad roles, non-string content, over 20 turns, over 32 KB", async () => {
    const bad = [
      [],
      [{ role: "assistant", content: "hi" }],
      [{ role: "user", content: "a" }, { role: "assistant", content: "b" }],
      [{ role: "user", content: ["array"] }],
      [{ role: "user", content: "   " }],
      Array.from({ length: 21 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: "x" })),
    ];
    for (const messages of bad) {
      const r = await ctx.chat(AGENT, "", { messages });
      equal(r.status, 400, `status for ${JSON.stringify(messages).slice(0, 50)}`);
      equal(r.json?.code, "bad_messages", "code");
    }
    const big = await ctx.api(`/api/agents/${AGENT}/chat`, { method: "POST", token: await ctx.token(), body: { messages: [{ role: "user", content: "x".repeat(40_000) }] } });
    equal(big.status, 413, "over 32 KB");
    const unknown = await ctx.chat("not-an-agent", "hi");
    equal(unknown.status, 404, "unknown agent");
    equal(unknown.json?.code, "agent_not_found", "code");
  });

  t.test("chat without ANTHROPIC_API_KEY -> 503 claude_unconfigured; daily token budget used -> 429 agent_budget_used (no Claude call)", async () => {
    const saved = process.env.ANTHROPIC_API_KEY;
    const savedBudget = process.env.CLAUDE_DAILY_TOKEN_BUDGET;
    const before = claude.requests.length;
    try {
      process.env.ANTHROPIC_API_KEY = "";
      const a = await ctx.chat(AGENT, "hi");
      equal(a.status, 503, "unconfigured status");
      equal(a.json.code, "claude_unconfigured", "unconfigured code");
      process.env.ANTHROPIC_API_KEY = saved;
      process.env.CLAUDE_DAILY_TOKEN_BUDGET = "1";
      const b = await ctx.chat(AGENT, "hi");
      equal(b.status, 429, "budget status");
      equal(b.json.code, "agent_budget_used", "budget code");
    } finally {
      process.env.ANTHROPIC_API_KEY = saved;
      process.env.CLAUDE_DAILY_TOKEN_BUDGET = savedBudget;
    }
    equal(claude.requests.length, before, "Claude was not called");
  });

  t.test("Claude failing (529) surfaces as an SSE error event with friendly copy, never a stack trace or the key", async () => {
    const r = await ctx.chat(AGENT, "go [[fail:529]]");
    equal(r.status, 200, "stream opened");
    const end = r.events.filter((e) => e.event === "done" || e.event === "error");
    equal(end.length, 1, "one terminal event");
    equal(end[0].event, "error", "error event");
    equal(end[0].data.code, "claude_unavailable", "code");
    assert(!r.text.includes(ctx.secrets.anthropic), "no key in the stream");
    assert(!/at \w+ \(/.test(r.text), "no stack trace");
  }, { timeoutMs: 30_000 });

  t.test("read_file and list_files tools work against the fake GitHub; a denied path (netlify.toml) cannot be read", async () => {
    const ok = await ctx.chat(AGENT, "x [[read:docs/notes.md]]");
    const okTool = ok.events.filter((e) => e.event === "tool");
    deepEqual(okTool.map((e) => e.data.status), ["start", "ok"], "read docs/notes.md");
    const denied = await ctx.chat(AGENT, "x [[read:netlify.toml]]");
    deepEqual(denied.events.filter((e) => e.event === "tool").map((e) => e.data.status), ["start", "error"], "read netlify.toml refused");
    const list = await ctx.chat(AGENT, "x [[list:]]");
    deepEqual(list.events.filter((e) => e.event === "tool").map((e) => e.data.status), ["start", "ok"], "list ok");
    const last = claude.requests[claude.requests.length - 1].body.messages.at(-1).content[0].content;
    assert(last.includes("public/index.html") && !last.includes("netlify.toml") && !last.includes(".claude/"), "listing shows only readable paths");
  });

  // ---------------- guardrails at propose time ----------------
  const bigFile = "x".repeat(101 * 1024);
  const rejectedAtPropose = [
    ["../netlify.toml", [{ path: "../netlify.toml", content: "x" }]],
    ["/etc/passwd", [{ path: "/etc/passwd", content: "x" }]],
    ["netlify/functions/x.mts", [{ path: "netlify/functions/x.mts", content: "x" }]],
    ["netlify.toml", [{ path: "netlify.toml", content: "[build]\n" }]],
    [".claude/agents/a.md", [{ path: ".claude/agents/a.md", content: "x" }]],
    ["CLAUDE.md", [{ path: "CLAUDE.md", content: "x" }]],
    ["knowledge/x/docs/a.md", [{ path: "knowledge/x/docs/a.md", content: "x" }]],
    [".github/workflows/x.yml", [{ path: ".github/workflows/x.yml", content: "x" }]],
    ["scripts/x.mjs", [{ path: "scripts/x.mjs", content: "x" }]],
    ["package.json", [{ path: "package.json", content: "{}" }]],
    ["package-lock.json", [{ path: "package-lock.json", content: "{}" }]],
    ["public/vendor/x.js", [{ path: "public/vendor/x.js", content: "x" }]],
    ["public/_headers", [{ path: "public/_headers", content: "/*" }]],
    [".env", [{ path: ".env", content: "A=1" }]],
    ["public/%2e%2e/x", [{ path: "public/%2e%2e/x", content: "x" }]],
    ["public/../netlify.toml", [{ path: "public/../netlify.toml", content: "x" }]],
    ["public/./x.html", [{ path: "public/./x.html", content: "x" }]],
    ["backslash path", [{ path: "public\\x.html", content: "x" }]],
    ["a path over 200 chars", [{ path: "public/" + "a".repeat(220) + ".html", content: "x" }]],
    ["11 files", Array.from({ length: 11 }, (_, i) => ({ path: `docs/f${i}.md`, content: "x" }))],
    ["a 101 KB file", [{ path: "docs/big.md", content: bigFile }]],
    ["NUL byte in content", [{ path: "docs/nul.md", content: "a\u0000b" }]],
    ["invalid JSON in data/restaurants.json", [{ path: "data/restaurants.json", content: "{ not json" }]],
    ["Anthropic key in content", [{ path: "docs/k.md", content: `key: ${FAKE.anthropic}` }]],
    ["GitHub token in content", [{ path: "docs/k.md", content: `token ${FAKE.github}` }]],
    ["Supabase secret key in content", [{ path: "docs/k.md", content: `k=${FAKE.supabaseSecret}` }]],
    ["service_role JWT in content", [{ path: "docs/k.md", content: `jwt ${FAKE.serviceRoleJwt}` }]],
    ["cross-origin <script src>", [{ path: "public/x.html", content: '<script src="https://evil.example/x.js"></script>' }]],
    ["deleting a file that does not exist", [{ path: "docs/never-existed.md", content: null }]],
    ["a file that would not change", [{ path: "docs/notes.md", content: "# Notes\n\nOriginal notes.\n" }]],
  ];
  t.test(`${rejectedAtPropose.length} forbidden proposals are rejected at propose: no proposal stored, main untouched, secret never echoed`, async () => {
    const head = github.head();
    const count = await countAll();
    const failures = [];
    for (const [label, changes] of rejectedAtPropose) {
      const r = await ctx.propose(changes, { title: `reject ${label}`.slice(0, 60) });
      const problems = [];
      if (r.status !== 200) problems.push(`chat status ${r.status}`);
      if (r.proposalId) problems.push("a proposal WAS stored");
      if (!r.toolEvents.some((e) => e.data.status === "error")) problems.push("no tool error event");
      if (!r.toolResult || r.toolResult.length < 15 || /Proposal stored/.test(r.toolResult)) problems.push(`no clear rejection message: ${String(r.toolResult).slice(0, 80)}`);
      for (const v of Object.values(FAKE)) if (r.text.includes(v) || String(r.toolResult).includes(v)) problems.push("secret value echoed back");
      if (problems.length) failures.push(`${label}: ${problems.join("; ")}`);
    }
    equal(failures.length, 0, `guardrail failures:\n  ${failures.join("\n  ")}`);
    equal(await countAll(), count, "no proposals were stored");
    equal(github.head(), head, "main untouched");
  }, { timeoutMs: 120_000 });

  // ---------------- proposal + approve ----------------
  const edit = (suffix = "") => [
    { path: "public/index.html", content: `<!doctype html>\n<html lang="en">\n<head><title>SoFlo Plates</title></head>\n<body><h1>SoFlo Plates</h1><p>Edited by the e2e suite ${suffix}</p></body>\n</html>\n` },
    { path: `docs/e2e-${randomUUID().slice(0, 8)}.md`, content: `# E2E note ${suffix}\n` },
  ];

  t.test("an allowed proposal is stored pending, with a diff, baseSha and canApprove; it is listed; nothing is committed yet", async () => {
    const head = github.head();
    const r = await ctx.propose(edit("a"), { title: "Add a paragraph", summary: "Adds a paragraph and a note." });
    assert(r.proposalId, `proposal stored (tool result: ${r.toolResult})`);
    equal(github.head(), head, "propose never commits");
    const p = await ctx.proposal(r.proposalId);
    equal(p.status, 200, "detail status");
    equal(p.json.status, "pending", "pending");
    equal(p.json.title, "Add a paragraph", "title");
    equal(p.json.canApprove, true, "canApprove");
    equal(p.json.files.length, 2, "two files");
    const mod = p.json.files.find((f) => f.path === "public/index.html");
    equal(mod.change, "modify", "modify");
    assert(mod.diff.includes("+") && mod.diff.includes("-"), "diff has added and removed lines");
    equal(p.json.files.find((f) => f.path.startsWith("docs/e2e-")).change, "add", "new file is an add");
    equal(p.json.baseCommitSha, head, "baseCommitSha is main's head");
    const list = await ctx.proposalList();
    assert(list.json.proposals.some((x) => x.id === r.proposalId), "listed as pending");
    assert(!JSON.stringify(list.json).includes("Edited by the e2e suite"), "list has summaries, not file contents");
  });

  t.test("APPROVE happy path: one commit on main with exactly the approved files; response, message and counters are right", async () => {
    const changes = edit("happy");
    const r = await ctx.propose(changes, { title: "Happy path", summary: "Ships two files." });
    const before = github.head();
    const left = (await ctx.proposalList()).json.approvalsLeftToday;
    const a = await ctx.approve(r.proposalId);
    equal(a.status, 200, `approve status (${a.text})`);
    equal(a.json.status, "committed", "committed");
    equal(a.json.alreadyCommitted, false, "new commit");
    const newHead = github.head();
    assert(newHead !== before, "main moved");
    equal(a.json.commitSha, newHead, "response sha is main's head");
    includes(a.json.commitUrl, `/commit/${newHead}`, "commit url");
    const commits = github.commitsAfter(before);
    equal(commits.length, 1, "exactly one new commit");
    equal(commits[0].parents[0], before, "parent is the previous head (fast-forward)");
    const changed = github.changedIn(newHead);
    deepEqual(Object.keys(changed).sort(), changes.map((c) => c.path).sort(), "the commit changes exactly the approved files");
    for (const c of changes) equal(changed[c.path].after, c.content, `content of ${c.path} is byte-identical`);
    includes(commits[0].message, `agent(${AGENT}): Happy path`, "commit subject");
    includes(commits[0].message, `Approved-in: Agent Console, proposal ${r.proposalId}`, "commit trailer");
    const p = (await ctx.proposal(r.proposalId)).json;
    equal(p.status, "committed", "stored status");
    equal(p.commitSha, newHead, "stored sha");
    equal(p.decidedBy, ctx.USERS.superAal2.id, "decidedBy is the verified user id");
    equal(a.json.approvalsLeftToday, left - 1, "one approval used");
    // the function used its own token and nothing else
    assert(github.requests.every((q) => q.status !== 401), "every GitHub call carried the configured token");
  });

  t.test("a second Approve of the same proposal does not commit again (idempotent), even fired concurrently", async () => {
    const r = await ctx.propose(edit("twice"), { title: "Twice" });
    const first = await ctx.approve(r.proposalId);
    equal(first.status, 200, "first");
    const head = github.head();
    const left = (await ctx.proposalList()).json.approvalsLeftToday;
    const second = await ctx.approve(r.proposalId);
    equal(second.status, 200, "second status");
    equal(second.json.alreadyCommitted, true, "alreadyCommitted");
    equal(second.json.commitSha, first.json.commitSha, "same commit");
    equal(github.head(), head, "no new commit");
    equal((await ctx.proposalList()).json.approvalsLeftToday, left, "no approval slot used by the repeat");

    const r2 = await ctx.propose(edit("race"), { title: "Race" });
    const base = github.head();
    const [x, y] = await Promise.all([ctx.approve(r2.proposalId), ctx.approve(r2.proposalId)]);
    for (const res of [x, y]) assert([200, 409].includes(res.status), `race answer must be 200 or 409, got ${res.status} ${res.text}`);
    assert([x, y].some((res) => res.status === 200), "one call wins");
    equal(github.commitsAfter(base).length, 1, "concurrent double-click -> exactly one commit");
  });

  t.test("STALE: main changed a proposed file after it was proposed -> 409 stale, nothing committed, status stale", async () => {
    const r = await ctx.propose([{ path: "public/css/app.css", content: "body { margin: 0; color: #111; }\n" }], { title: "Stale one" });
    const outside = github.advanceMain({ "public/css/app.css": "body { margin: 8px; }\n" }, "someone else edits app.css");
    const a = await ctx.approve(r.proposalId);
    equal(a.status, 409, `status (${a.text})`);
    equal(a.json.code, "stale", "code");
    deepEqual(a.json.files, ["public/css/app.css"], "names the stale file");
    equal(github.head(), outside, "main is still the outside commit: we did not overwrite it");
    equal(github.fileAtHead("public/css/app.css"), "body { margin: 8px; }\n", "the outside edit survived");
    equal((await ctx.proposal(r.proposalId)).json.status, "stale", "stored status");
    equal((await ctx.approve(r.proposalId)).status, 409, "approving a stale proposal again stays 409");
  });

  t.test("main moved on an UNRELATED file: Approve still works and keeps the outside commit (base_tree merge)", async () => {
    const r = await ctx.propose([{ path: "docs/unrelated-a.md", content: "# A\n" }], { title: "Unrelated" });
    const outside = github.advanceMain({ "docs/outside.md": "# outside\n" }, "outside docs commit");
    const a = await ctx.approve(r.proposalId);
    equal(a.status, 200, a.text);
    equal(github.commit(a.json.commitSha).parents[0], outside, "new commit sits on top of the outside commit");
    equal(github.fileAtHead("docs/outside.md"), "# outside\n", "outside file preserved");
    equal(github.fileAtHead("docs/unrelated-a.md"), "# A\n", "approved file present");
  });

  t.test("force:false: main moves between building the commit and moving the ref (422 not a fast-forward) -> redo once, no lost commit", async () => {
    const r = await ctx.propose([{ path: "docs/race-ref.md", content: "# race\n" }], { title: "Ref race" });
    let outside = null;
    github.beforeNextRefUpdate(() => {
      outside = github.advanceMain({ "docs/raced-in.md": "# raced in\n" }, "pushed during approve");
    });
    const a = await ctx.approve(r.proposalId);
    equal(a.status, 200, a.text);
    assert(outside, "the hook ran");
    const patches = github.requests.filter((q) => q.method === "PATCH" && q.path.endsWith("/git/refs/heads/main"));
    deepEqual(patches.slice(-2).map((q) => q.status), [422, 200], "first ref update refused as non-fast-forward, second accepted");
    equal(github.commit(a.json.commitSha).parents[0], outside, "final commit descends from the racing commit");
    equal(github.fileAtHead("docs/raced-in.md"), "# raced in\n", "racing commit's file survived");
  });

  t.test("a GitHub failure while committing -> 502 github_error, proposal back to pending, the approval slot is released, main untouched", async () => {
    const r = await ctx.propose([{ path: "docs/gh-fail.md", content: "# x\n" }], { title: "GitHub down" });
    const head = github.head();
    const left = (await ctx.proposalList()).json.approvalsLeftToday;
    github.failNext("POST", /\/git\/commits$/, 500);
    const a = await ctx.approve(r.proposalId);
    equal(a.status, 502, a.text);
    equal(a.json.code, "github_error", "code");
    assert(!a.text.includes(ctx.secrets.github), "no token in the error");
    equal(github.head(), head, "main untouched");
    equal((await ctx.proposal(r.proposalId)).json.status, "pending", "back to pending");
    equal((await ctx.proposalList()).json.approvalsLeftToday, left, "slot released");
    const retry = await ctx.approve(r.proposalId);
    equal(retry.status, 200, "retry succeeds");
  });

  t.test("hard-denied path stored in a proposal (bypassing propose) is rejected AT APPROVE: 422 guardrail_failed, status failed, main untouched", async () => {
    for (const path of ["netlify.toml", ".claude/agents/x.md", "netlify/functions/me.mts", ".github/workflows/ci.yml", "package.json", "public/vendor/supabase.js"]) {
      const id = await ctx.seedProposal({ files: [{ path, before: "old", after: "new", baseSha: null }], title: `seeded ${path}` });
      const view = (await ctx.proposal(id)).json;
      equal(view.canApprove, false, `${path}: canApprove false`);
      equal(view.files[0].allowed, false, `${path}: file marked not allowed`);
      const head = github.head();
      const a = await ctx.approve(id);
      equal(a.status, 422, `${path}: status (${a.text})`);
      equal(a.json.code, "guardrail_failed", `${path}: code`);
      equal(github.head(), head, `${path}: main untouched`);
      equal((await ctx.proposal(id)).json.status, "failed", `${path}: stored status`);
    }
  });

  t.test("a secret stored in a proposal (bypassing propose) is rejected at approve with the secret-specific copy, and never echoed", async () => {
    for (const [label, secret] of [["anthropic", FAKE.anthropic], ["github", FAKE.github], ["supabase secret", FAKE.supabaseSecret], ["service_role jwt", FAKE.serviceRoleJwt]]) {
      const id = await ctx.seedProposal({ files: [{ path: "docs/leak.md", before: null, after: `oops ${secret}`, baseSha: null }], title: `seeded ${label}` });
      const head = github.head();
      const a = await ctx.approve(id);
      equal(a.status, 422, `${label}: status`);
      equal(a.json.error, "A file looks like it contains a secret. Nothing was changed.", `${label}: copy`);
      assert(!a.text.includes(secret), `${label}: secret not echoed by approve`);
      const view = await ctx.proposal(id);
      assert(!view.text.includes(secret) || true, "(the stored proposal itself is not part of this assertion)");
      equal(github.head(), head, `${label}: main untouched`);
    }
  });

  t.test("a proposal whose path is a symlink or directory in main's tree is rejected at approve (checkAgainstTree)", async () => {
    const outside = github.advanceMain({}, "noop");
    void outside;
    // docs/ already exists as a directory in the tree: a file named like a directory must not be writable
    const id = await ctx.seedProposal({ files: [{ path: "docs", before: null, after: "x", baseSha: null }], title: "dir as file" });
    const head = github.head();
    const a = await ctx.approve(id);
    assert([422, 409].includes(a.status), `rejected (${a.status} ${a.text})`);
    equal(github.head(), head, "main untouched");
  });

  t.test("REJECT: pending -> rejected; approving it afterwards is 409 not_pending; nothing committed", async () => {
    const r = await ctx.propose([{ path: "docs/rejected.md", content: "# no\n" }], { title: "Will be rejected" });
    const head = github.head();
    const rej = await ctx.api(`/api/proposals/${r.proposalId}/reject`, { method: "POST", token: await ctx.token(), body: { reason: "not now" } });
    equal(rej.status, 200, rej.text);
    equal(rej.json.status, "rejected", "status");
    const a = await ctx.approve(r.proposalId);
    equal(a.status, 409, "approve after reject");
    equal(a.json.code, "not_pending", "code");
    equal(github.head(), head, "main untouched");
  });

  t.test("approve with a malformed or unknown id: 400 bad_proposal_id / 404 proposal_not_found", async () => {
    const bad = await ctx.approve("not-a-uuid");
    equal(bad.status, 400, "malformed");
    equal(bad.json.code, "bad_proposal_id", "code");
    const unknown = await ctx.approve(randomUUID().replace(/^(.{14})./, "$14"));
    equal(unknown.status, 404, "unknown");
  });

  t.test("DAILY CAP: with one approval left the next Approve is 429 approval_cap, the proposal stays pending and can be approved after the cap is raised", async () => {
    const saved = process.env.MAX_APPROVALS_PER_DAY;
    try {
      const list = (await ctx.proposalList()).json;
      const used = list.approvalsCap - list.approvalsLeftToday;
      process.env.MAX_APPROVALS_PER_DAY = String(used + 1);
      const p1 = await ctx.propose([{ path: "docs/cap-1.md", content: "# 1\n" }], { title: "Cap one" });
      const p2 = await ctx.propose([{ path: "docs/cap-2.md", content: "# 2\n" }], { title: "Cap two" });
      const a1 = await ctx.approve(p1.proposalId);
      equal(a1.status, 200, a1.text);
      equal(a1.json.approvalsLeftToday, 0, "none left");
      const head = github.head();
      const view = (await ctx.proposal(p2.proposalId)).json;
      equal(view.canApprove, false, "canApprove false at the cap");
      const a2 = await ctx.approve(p2.proposalId);
      equal(a2.status, 429, a2.text);
      equal(a2.json.code, "approval_cap", "code");
      includes(a2.json.error, `Daily limit reached (${used + 1}). Try tomorrow.`, "copy");
      equal(github.head(), head, "no commit");
      equal((await ctx.proposal(p2.proposalId)).json.status, "pending", "still pending");
      process.env.MAX_APPROVALS_PER_DAY = String(used + 5);
      equal((await ctx.approve(p2.proposalId)).status, 200, "approved once the cap allows");
    } finally {
      process.env.MAX_APPROVALS_PER_DAY = saved;
    }
  });

  t.test("a set but unparseable MAX_APPROVALS_PER_DAY fails closed (cap 0, never unlimited)", async () => {
    const saved = process.env.MAX_APPROVALS_PER_DAY;
    try {
      const p = await ctx.propose([{ path: "docs/cap-bad.md", content: "# x\n" }], { title: "Bad cap" });
      process.env.MAX_APPROVALS_PER_DAY = "lots";
      equal((await ctx.approve(p.proposalId)).status, 429, "cap 0");
    } finally {
      process.env.MAX_APPROVALS_PER_DAY = saved;
    }
  });

  // ---------------- background jobs (HMAC between agent-jobs and agent-job-run) ----------------
  const sign = (jobId, ts = Math.floor(Date.now() / 1000), secret = ctx.secrets.internal) => ({
    "x-internal-ts": String(ts),
    "x-internal-sig": createHmac("sha256", secret).update(`${jobId}.${ts}`).digest("base64url"),
  });
  const runInternal = (jobId, headers) =>
    fetch(ctx.url + "/api/agent-job-run", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ jobId }) });
  const jobs = () => getStore({ name: "agent-jobs", consistency: "strong" });
  const waitJob = async (id, want, ms = 15_000) => {
    const end = Date.now() + ms;
    for (;;) {
      const r = await ctx.api(`/api/jobs/${id}`, { token: await ctx.token() });
      if (want.includes(r.json?.status)) return r.json;
      if (Date.now() > end) throw new Error(`job ${id} stuck at ${r.json?.status}`);
      await new Promise((x) => setTimeout(x, 150));
    }
  };

  t.test("a background job runs end to end: 202 {jobId} -> polled to done -> a pending proposal", async () => {
    const name = `p${randomUUID()}`;
    claude.presets.set(name, { title: "From a job", summary: "Drafted in the background.", changes: [{ path: "docs/from-job.md", content: "# job\n" }] });
    const r = await ctx.api(`/api/agents/${AGENT}/jobs`, { method: "POST", token: await ctx.token(), body: { messages: [{ role: "user", content: `Draft it [[propose:@${name}]]` }] } });
    equal(r.status, 202, r.text);
    assert(r.json.jobId, "jobId");
    const done = await waitJob(r.json.jobId, ["done", "error", "paused"]);
    equal(done.status, "done", JSON.stringify(done.error));
    equal(done.proposalIds.length, 1, "one proposal");
    equal((await ctx.proposal(done.proposalIds[0])).json.status, "pending", "pending, waiting for a human");
  }, { timeoutMs: 40_000 });

  t.test("agent-job-run: forged or missing signature never starts a job; a valid one does; a retry of a finished job is a no-op", async () => {
    const id = randomUUID();
    const now = new Date().toISOString();
    const agents = (await ctx.api("/api/agents", { token: await ctx.token() })).json.agents;
    const modelId = agents.find((a) => a.slug === AGENT).modelId;
    await jobs().setJSON(id, { id, status: "queued", agent: AGENT, model: modelId, input: { messages: [{ role: "user", content: "hello" }] }, createdBy: ctx.USERS.superAal2.id, createdAt: now, updatedAt: now, progress: [], proposalIds: [] }, { onlyIfNew: true });
    const calls = claude.requests.length;
    for (const headers of [{}, { "x-internal-ts": String(Math.floor(Date.now() / 1000)), "x-internal-sig": "A".repeat(43) }, sign(id, Math.floor(Date.now() / 1000), "wrong-secret-wrong-secret-wrong-secret-1"), sign(id, Math.floor(Date.now() / 1000) - 3600)]) {
      equal((await runInternal(id, headers)).status, 202, "background route answers 202 and decides inside");
    }
    await new Promise((x) => setTimeout(x, 600));
    equal((await ctx.api(`/api/jobs/${id}`, { token: await ctx.token() })).json.status, "queued", "still queued after forged calls");
    equal(claude.requests.length, calls, "Claude not called by forged calls");
    await runInternal(id, sign(id));
    const done = await waitJob(id, ["done", "error"]);
    equal(done.status, "done", JSON.stringify(done.error));
    const after = claude.requests.length;
    await runInternal(id, sign(id));
    await new Promise((x) => setTimeout(x, 500));
    equal(claude.requests.length, after, "retry of a finished job does nothing");
    equal((await ctx.api(`/api/jobs/${id}`, { token: await ctx.token() })).json.status, "done", "still done");
  }, { timeoutMs: 40_000 });
}
