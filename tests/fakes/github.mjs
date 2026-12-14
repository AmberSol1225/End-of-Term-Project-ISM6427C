// Fake GitHub REST API (Git Data + Contents subset) on an in-memory repository.
// netlify/lib/github.ts reads GITHUB_API_URL, so Approve commits here and never to the real repo.
//
// Semantics that matter for the Approve flow:
//   - blob/tree/commit shas are real content hashes (blob sha == git's `sha1("blob <n>\0<bytes>")`),
//     so the function's integrity check on POST /git/blobs passes only if the bytes were stored intact;
//   - POST /git/trees applies `tree` entries on top of `base_tree` (sha:null deletes), like GitHub;
//   - PATCH /git/refs/heads/<branch> with force:false answers 422 "Update is not a fast forward" unless the new
//     commit descends from the current head. The function treats 409 and 422 as "main moved";
//   - every request must carry `Authorization: Bearer <token>`, else 401.
// Test controls: advanceMain() (an outside commit), beforeRefUpdate hook, failNext(), commitsAfter().
import { createHash } from "node:crypto";
import { listen, parseJson, sendJson } from "./util.mjs";

const sha1 = (s) => createHash("sha1").update(s).digest("hex");
export const blobSha = (content) => {
  const buf = Buffer.from(content, "utf8");
  return createHash("sha1").update(`blob ${buf.length}\0`).update(buf).digest("hex");
};

/** Default seed: a few allow-listed files plus files the console must never touch. */
export const SEED_FILES = {
  "public/index.html": "<!doctype html>\n<html lang=\"en\">\n<head><title>SoFlo Plates</title></head>\n<body><h1>SoFlo Plates</h1></body>\n</html>\n",
  "public/css/app.css": "body { margin: 0; }\n",
  "public/js/app.js": "console.log('app');\n",
  "docs/notes.md": "# Notes\n\nOriginal notes.\n",
  "data/restaurants.json": JSON.stringify({ version: 1, updated: "2026-12-14", restaurants: [] }, null, 2) + "\n",
  "tests/unit/example.test.ts": "export {};\n",
  // outside the allow-list: present so the tree looks like the real repository
  "netlify.toml": "[build]\n  publish = \"public\"\n",
  "package.json": "{\n  \"name\": \"seed\"\n}\n",
  ".claude/agents/orchestrator.md": "---\nname: orchestrator\n---\nSeed.\n",
  "netlify/functions/me.mts": "export default () => new Response('seed');\n",
  ".github/workflows/ci.yml": "name: ci\non: push\n",
  "public/vendor/supabase.js": "/* vendored stub */\n",
  "README.md": "# Seed repo\n",
};

export async function startGithub({ repo, token, branch = "main", files = SEED_FILES } = {}) {
  const blobs = new Map(); // sha -> content
  const trees = new Map(); // sha -> Map(path -> {mode, sha})
  const commits = new Map(); // sha -> {sha, tree, parents, message, seq}
  const refs = new Map(); // branch -> sha
  const requests = [];
  let seq = 0;
  const hooks = { beforeRefUpdate: null };
  const failures = []; // {method, re, status, once}

  function putBlob(content) {
    const sha = blobSha(content);
    blobs.set(sha, content);
    return sha;
  }
  function putTree(map) {
    const entries = [...map.entries()].sort(([a], [b]) => (a < b ? -1 : 1));
    const sha = sha1("tree\n" + entries.map(([p, e]) => `${e.mode} ${e.sha} ${p}`).join("\n"));
    trees.set(sha, new Map(map));
    return sha;
  }
  function putCommit({ tree, parents, message }) {
    seq++;
    const sha = sha1(`commit\n${tree}\n${parents.join(",")}\n${message}\n${seq}`);
    commits.set(sha, { sha, tree, parents, message, seq });
    return sha;
  }
  function isAncestor(ancestor, of) {
    const seen = new Set();
    const stack = [of];
    while (stack.length) {
      const s = stack.pop();
      if (s === ancestor) return true;
      if (seen.has(s)) continue;
      seen.add(s);
      stack.push(...(commits.get(s)?.parents ?? []));
    }
    return false;
  }
  const flat = (commitSha) => trees.get(commits.get(commitSha).tree);

  // seed
  const seedMap = new Map();
  for (const [path, v] of Object.entries(files)) {
    const content = typeof v === "string" ? v : v.content;
    const mode = typeof v === "string" ? "100644" : v.mode;
    seedMap.set(path, { mode, sha: putBlob(content) });
  }
  const root = putCommit({ tree: putTree(seedMap), parents: [], message: "seed" });
  refs.set(branch, root);

  const resolve = (ref) => {
    if (refs.has(ref)) return refs.get(ref);
    if (commits.has(ref)) return ref;
    return null;
  };
  const authed = (req) => req.headers.authorization === `Bearer ${token}` && !!req.headers["x-github-api-version"];

  const srv = await listen(async (req, res, url, body) => {
    const entry = { method: req.method, path: url.pathname, status: 0 };
    requests.push(entry);
    const out = (status, payload) => {
      entry.status = status;
      sendJson(res, status, payload);
    };
    if (!authed(req)) return out(401, { message: "Bad credentials" });
    const prefix = `/repos/${repo}`;
    if (!url.pathname.startsWith(prefix + "/")) return out(404, { message: "Not Found" });
    const path = decodeURIComponent(url.pathname.slice(prefix.length));
    const data = parseJson(body) ?? {};

    const idx = failures.findIndex((f) => f.method === req.method && f.re.test(path));
    if (idx >= 0) {
      const f = failures[idx];
      if (f.once) failures.splice(idx, 1);
      return out(f.status, { message: "injected failure" });
    }

    let m;
    if ((m = /^\/git\/ref\/heads\/(.+)$/.exec(path)) && req.method === "GET") {
      const sha = refs.get(m[1]);
      return sha ? out(200, { ref: `refs/heads/${m[1]}`, object: { sha, type: "commit" } }) : out(404, { message: "Not Found" });
    }
    if ((m = /^\/git\/commits\/([0-9a-f]{40})$/.exec(path)) && req.method === "GET") {
      const c = commits.get(m[1]);
      return c ? out(200, { sha: c.sha, tree: { sha: c.tree }, parents: c.parents.map((sha) => ({ sha })), message: c.message }) : out(404, { message: "Not Found" });
    }
    if ((m = /^\/git\/trees\/(.+)$/.exec(path)) && req.method === "GET") {
      const c = resolve(m[1]);
      const map = c ? flat(c) : trees.get(m[1]);
      if (!map) return out(404, { message: "Not Found" });
      const tree = [];
      const dirs = new Set();
      for (const [p, e] of [...map.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
        const parts = p.split("/");
        for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join("/"));
        const isSub = e.mode === "160000";
        tree.push({ path: p, mode: e.mode, type: isSub ? "commit" : "blob", sha: e.sha, ...(isSub ? {} : { size: Buffer.byteLength(blobs.get(e.sha) ?? "") }) });
      }
      for (const d of dirs) tree.push({ path: d, mode: "040000", type: "tree", sha: sha1("dir:" + d) });
      tree.sort((a, b) => (a.path < b.path ? -1 : 1));
      return out(200, { sha: c ? commits.get(c).tree : m[1], tree, truncated: false });
    }
    if ((m = /^\/contents\/(.+)$/.exec(path)) && req.method === "GET") {
      const c = resolve(url.searchParams.get("ref") ?? branch);
      if (!c) return out(404, { message: "No commit found for the ref" });
      const map = flat(c);
      const e = map.get(m[1]);
      if (!e) {
        const isDir = [...map.keys()].some((p) => p.startsWith(m[1] + "/"));
        return isDir ? out(200, [{ type: "dir", path: m[1] }]) : out(404, { message: "Not Found" });
      }
      if (e.mode === "120000") return out(200, { type: "symlink", path: m[1], sha: e.sha });
      if (e.mode === "160000") return out(200, { type: "submodule", path: m[1], sha: e.sha });
      const content = blobs.get(e.sha) ?? "";
      return out(200, { type: "file", path: m[1], sha: e.sha, size: Buffer.byteLength(content), encoding: "base64", content: Buffer.from(content).toString("base64") });
    }
    if (path === "/git/blobs" && req.method === "POST") {
      if (typeof data.content !== "string" || data.encoding !== "utf-8") return out(422, { message: "Invalid blob" });
      return out(201, { sha: putBlob(data.content) });
    }
    if (path === "/git/trees" && req.method === "POST") {
      const base = data.base_tree ? trees.get(data.base_tree) : new Map();
      if (!base || !Array.isArray(data.tree)) return out(422, { message: "Invalid tree" });
      const next = new Map(base);
      for (const t of data.tree) {
        if (typeof t.path !== "string") return out(422, { message: "Invalid tree entry" });
        if (t.sha === null) next.delete(t.path);
        else if (blobs.has(t.sha)) next.set(t.path, { mode: t.mode ?? "100644", sha: t.sha });
        else return out(422, { message: `GitRPC::BadObjectState: ${t.sha}` });
      }
      return out(201, { sha: putTree(next) });
    }
    if (path === "/git/commits" && req.method === "POST") {
      if (!trees.has(data.tree) || !Array.isArray(data.parents) || data.parents.some((p) => !commits.has(p)) || typeof data.message !== "string") {
        return out(422, { message: "Invalid commit" });
      }
      return out(201, { sha: putCommit({ tree: data.tree, parents: data.parents, message: data.message }) });
    }
    if ((m = /^\/git\/refs\/heads\/(.+)$/.exec(path)) && req.method === "PATCH") {
      if (hooks.beforeRefUpdate) {
        const h = hooks.beforeRefUpdate;
        hooks.beforeRefUpdate = null; // one shot
        await h();
      }
      const cur = refs.get(m[1]);
      if (!cur) return out(404, { message: "Reference does not exist" });
      if (!commits.has(data.sha)) return out(422, { message: "Object does not exist" });
      if (data.force !== true && !isAncestor(cur, data.sha)) return out(422, { message: "Update is not a fast forward" });
      refs.set(m[1], data.sha);
      return out(200, { ref: `refs/heads/${m[1]}`, object: { sha: data.sha, type: "commit" } });
    }
    if ((m = /^\/compare\/([0-9a-f]{40})\.\.\.([0-9a-f]{40})$/.exec(path)) && req.method === "GET") {
      const [, a, b] = m;
      if (!commits.has(a) || !commits.has(b)) return out(404, { message: "Not Found" });
      const status = a === b ? "identical" : isAncestor(a, b) ? "ahead" : isAncestor(b, a) ? "behind" : "diverged";
      return out(200, { status, ahead_by: commits.get(b).seq - commits.get(a).seq });
    }
    return out(404, { message: `fake github: no route ${req.method} ${path}` });
  });

  /** Files whose blob differs between a commit and its first parent: {path: {before, after}}. */
  function changedIn(sha) {
    const c = commits.get(sha);
    const after = flat(sha);
    const before = c.parents[0] ? flat(c.parents[0]) : new Map();
    const out = {};
    for (const [p, e] of after) if (before.get(p)?.sha !== e.sha) out[p] = { before: before.has(p) ? blobs.get(before.get(p).sha) : null, after: blobs.get(e.sha) };
    for (const [p, e] of before) if (!after.has(p)) out[p] = { before: blobs.get(e.sha), after: null };
    return out;
  }

  return {
    url: srv.url,
    requests,
    head: () => refs.get(branch),
    commit: (sha) => commits.get(sha) ?? null,
    changedIn,
    /** Commits after `sha` on the branch, oldest first (first-parent walk from the head). */
    commitsAfter(sha) {
      const list = [];
      let cur = refs.get(branch);
      while (cur && cur !== sha) {
        list.unshift(commits.get(cur));
        cur = commits.get(cur).parents[0];
      }
      return list;
    },
    fileAtHead: (path) => {
      const e = flat(refs.get(branch)).get(path);
      return e ? blobs.get(e.sha) : null;
    },
    pathsAtHead: () => [...flat(refs.get(branch)).keys()],
    /** An outside commit on top of the head (someone pushed to main). Returns the new head sha. */
    advanceMain(changes, message = "outside commit") {
      const parent = refs.get(branch);
      const map = new Map(flat(parent));
      for (const [p, content] of Object.entries(changes)) {
        if (content === null) map.delete(p);
        else map.set(p, { mode: "100644", sha: putBlob(content) });
      }
      const sha = putCommit({ tree: putTree(map), parents: [parent], message });
      refs.set(branch, sha);
      return sha;
    },
    /** Run `fn` once, right before the next ref update (to simulate main moving mid-approve). */
    beforeNextRefUpdate(fn) {
      hooks.beforeRefUpdate = fn;
    },
    /** Make the next (or every) request matching `method` and path regex answer `status`. */
    failNext(method, re, status, { once = true } = {}) {
      failures.push({ method, re, status, once });
    },
    clearFailures() {
      failures.length = 0;
      hooks.beforeRefUpdate = null;
    },
    close: srv.close,
  };
}
