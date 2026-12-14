// Finds every "/api/..." path used in code and checks it against api-contract.json.
// A path that matches no accepted or ADR-proposed route is "drift".
// Run: node 01-contract-drift-check.mjs [dir ...]   (default: the repo's knowledge/ examples)
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, extname, relative } from "node:path";
import assert from "node:assert/strict";

const here = new URL(".", import.meta.url).pathname;
const contract = JSON.parse(readFileSync(join(here, "api-contract.json"), "utf8"));

// "/api/agents/:slug/chat" -> /^\/api\/agents\/[^/]+\/chat$/
const toRegex = (p) => new RegExp("^" + p.split("/").map((s) => (s.startsWith(":") ? "[^/]+" : s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))).join("/") + "$");
const routes = contract.routes.map((r) => ({ ...r, re: toRegex(r.path) }));

// Normalise a path found in code: drop the query string, trailing glob or *, and
// turn template parts (${x}) and route params (:x) into a placeholder segment.
export function normalise(raw) {
  return raw.split("?")[0].replace(/^\*\*/, "").replace(/\$\{[^}]+\}/g, "X").replace(/\/:[A-Za-z]+/g, "/X").replace(/\*+$/, "").replace(/\/$/, "");
}
export function check(raw) {
  const path = normalise(raw);
  const hit = routes.find((r) => r.re.test(path));
  return hit ? { ok: true, route: hit.path, status: hit.status } : { ok: false, path };
}

const API_RE = /["'`](?:https?:\/\/[^"'`/]+|\*\*)?(\/api\/[A-Za-z0-9_\-/:${}.*?=&]*)["'`]/g;
function* files(dir) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* files(p);
    else if ([".mjs", ".js", ".html", ".ts"].includes(extname(p))) yield p;
  }
}

// 1. Self-test: the drift we actually found on 2026-12-14 must be flagged,
//    and the corrected forms must pass.
for (const bad of ["/api/recipe/52772", "/api/chat", "/api/recipe/:id"]) assert.equal(check(bad).ok, false, bad);
for (const good of ["/api/meal/52772", "/api/agents/wren/chat", "/api/agents/${agent}/chat", "/api/recipes?i=chicken_breast", "**/api/recipes*", "/api/proposals/p1/approve"]) assert.equal(check(good).ok, true, good);
console.log("self-test: old drift (/api/recipe/:id, /api/chat) flagged; fixed forms pass");

// 2. Scan the code.
const roots = process.argv.slice(2).length ? process.argv.slice(2) : [join(here, "../..")];
const drift = [], seen = new Map();
const self = new URL(import.meta.url).pathname;
for (const root of roots) for (const f of files(root)) {
  if (f === self) continue; // this file's self-test contains the bad paths on purpose
  for (const m of readFileSync(f, "utf8").matchAll(API_RE)) {
    const raw = m[1];
    if (/^\/api\/json\//.test(raw)) continue; // TheMealDB's own URL path, not ours
    if (normalise(raw) === "/api") continue;  // a bare "/api/" prefix test (e.g. a dev server), not a route
    const r = check(raw);
    const where = relative(join(here, "../.."), f);
    if (r.ok) seen.set(r.route, (seen.get(r.route) || 0) + 1);
    else drift.push(`${where}: ${raw}`);
  }
}
for (const [route, n] of [...seen].sort()) {
  const st = routes.find((r) => r.path === route).status;
  console.log(`ok  ${route}${st === "proposed" ? " (proposed, ADR 0005)" : ""}: ${n} use(s)`);
}
for (const d of drift) console.log(`DRIFT ${d}`);
if (drift.length) { console.log(`${drift.length} path(s) not in the contract`); process.exit(1); }
console.log("OK 01-contract-drift-check");
