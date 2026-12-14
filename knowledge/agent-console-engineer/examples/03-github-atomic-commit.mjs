// Approve -> one atomic commit on main with the Git Data API (ref -> commit -> tree
// -> new commit -> PATCH ref with force:false), per
// https://docs.github.com/en/rest/git/{refs,commits,trees}?apiVersion=2022-11-28
// A small in-memory fake of those endpoints lets this run offline and proves the
// fast-forward guard: if main moved since the proposal was made, nothing is written.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

export async function commitProposal({ fetchImpl, token, repo, branch = "main", baseSha, files, message }) {
  const api = async (method, path, body) => {
    const res = await fetchImpl(`https://api.github.com/repos/${repo}${path}`, {
      method,
      headers: { accept: "application/vnd.github+json", authorization: `Bearer ${token}`, "x-github-api-version": "2022-11-28", "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(`GitHub ${method} ${path} -> ${res.status}`); e.status = res.status; throw e; }
    return json;
  };
  const ref = await api("GET", `/git/ref/heads/${branch}`);
  const head = ref.object.sha;
  if (baseSha && head !== baseSha) return { status: "stale", head };          // re-check before writing
  const parent = await api("GET", `/git/commits/${head}`);
  const tree = await api("POST", "/git/trees", {
    base_tree: parent.tree.sha,                                                // keep every other file
    tree: files.map((f) => f.delete ? { path: f.path, mode: "100644", type: "blob", sha: null }
                                    : { path: f.path, mode: "100644", type: "blob", content: f.content }),
  });
  const commit = await api("POST", "/git/commits", { message, tree: tree.sha, parents: [head] });
  try {
    await api("PATCH", `/git/refs/heads/${branch}`, { sha: commit.sha, force: false });
  } catch (e) {
    if (e.status === 409 || e.status === 422) return { status: "stale", head };
    throw e;
  }
  return { status: "committed", sha: commit.sha, url: `https://github.com/${repo}/commit/${commit.sha}` };
}

// ---- in-memory GitHub (only what the flow needs) ----
function fakeGitHub(initialFiles) {
  const h = (o) => createHash("sha1").update(JSON.stringify(o)).digest("hex");
  const trees = {}, commits = {}; let main;
  const t0 = h(initialFiles); trees[t0] = { ...initialFiles };
  main = h({ root: t0 }); commits[main] = { tree: t0, parents: [] };
  const calls = [];
  const fetchImpl = async (url, init) => {
    const path = new URL(url).pathname.replace(/^\/repos\/[^/]+\/[^/]+/, "");
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push(`${init.method} ${path}`);
    assert.match(init.headers.authorization, /^Bearer /);
    const json = (o, status = 200) => new Response(JSON.stringify(o), { status });
    if (init.method === "GET" && path === "/git/ref/heads/main") return json({ ref: "refs/heads/main", object: { type: "commit", sha: main } });
    if (init.method === "GET" && path.startsWith("/git/commits/")) { const c = commits[path.split("/").pop()]; return c ? json({ sha: path.split("/").pop(), tree: { sha: c.tree } }) : json({}, 404); }
    if (init.method === "POST" && path === "/git/trees") {
      const files = { ...trees[body.base_tree] };
      for (const e of body.tree) { if (e.sha === null) { if (!(e.path in files)) return json({ message: "not found" }, 422); delete files[e.path]; } else files[e.path] = e.content; }
      const sha = h(files); trees[sha] = files; return json({ sha }, 201);
    }
    if (init.method === "POST" && path === "/git/commits") { const sha = h(body); commits[sha] = { tree: body.tree, parents: body.parents }; return json({ sha }, 201); }
    if (init.method === "PATCH" && path === "/git/refs/heads/main") {
      const fastForward = commits[body.sha]?.parents.includes(main);
      if (!fastForward && !body.force) return json({ message: "Update is not a fast forward" }, 422);
      main = body.sha; return json({ ref: "refs/heads/main", object: { sha: main } });
    }
    return json({ message: "unexpected " + path }, 404);
  };
  return { fetchImpl, calls, filesOnMain: () => trees[commits[main].tree], head: () => main,
           pushElsewhere: (path, content) => { const files = { ...trees[commits[main].tree], [path]: content }; const t = h(files); trees[t] = files; const c = h({ t, p: main }); commits[c] = { tree: t, parents: [main] }; main = c; } };
}

// 1. Happy path: two files in one commit, other files untouched.
const gh = fakeGitHub({ "README.md": "# App", "data/restaurants.json": "[]", "docs/a.md": "old" });
const base = gh.head();
const r1 = await commitProposal({ fetchImpl: gh.fetchImpl, token: "test-token", repo: "owner/app", baseSha: base, message: "Console: add Versailles (proposal p_1)",
  files: [{ path: "data/restaurants.json", content: '[{"slug":"versailles"}]' }, { path: "docs/a.md", delete: true }] });
console.log(r1.status, gh.calls);
assert.equal(r1.status, "committed");
assert.deepEqual(gh.filesOnMain(), { "README.md": "# App", "data/restaurants.json": '[{"slug":"versailles"}]' });

// 2. Someone pushed after the proposal was created: refuse, write nothing.
const gh2 = fakeGitHub({ "docs/a.md": "v1" });
const stale = gh2.head(); gh2.pushElsewhere("docs/b.md", "new");
const r2 = await commitProposal({ fetchImpl: gh2.fetchImpl, token: "t", repo: "o/r", baseSha: stale, message: "m", files: [{ path: "docs/a.md", content: "v2" }] });
console.log("moved main ->", r2.status, "| calls:", gh2.calls.length);
assert.equal(r2.status, "stale"); assert.equal(gh2.filesOnMain()["docs/a.md"], "v1");

// 3. Race: main moves between our reads and the PATCH -> force:false makes GitHub refuse.
const gh3 = fakeGitHub({ "docs/a.md": "v1" });
const orig = gh3.fetchImpl;
gh3.fetchImpl = async (url, init) => { if (init.method === "PATCH") gh3.pushElsewhere("docs/c.md", "x"); return orig(url, init); };
const r3 = await commitProposal({ fetchImpl: gh3.fetchImpl, token: "t", repo: "o/r", message: "m", files: [{ path: "docs/a.md", content: "v2" }] });
console.log("race ->", r3.status);
assert.equal(r3.status, "stale"); assert.equal(gh3.filesOnMain()["docs/a.md"], "v1");
console.log("OK 03-github-atomic-commit");
