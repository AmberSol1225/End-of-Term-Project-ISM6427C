// The server-side guardrail every Console proposal passes on create AND approve:
// normalise the path, allow-list, hard-deny, size limits, and a secret scan.
// OWASP: "A control that runs only in the browser is advisory" and "Validate tool
// calls ... tool-specific parameter validation" (LLM Prompt Injection Prevention).
import assert from "node:assert/strict";
import { posix } from "node:path";

const ALLOW = [/^public\//, /^data\/restaurants\.json$/, /^docs\//, /^tests\//];
const DENY = [/^\.claude(\/|$)/, /^CLAUDE\.md$/i, /^\.github\//, /^netlify(\/|\.toml$)/, /^scripts\//, /^package(-lock)?\.json$/,
  /^(pnpm-lock\.yaml|yarn\.lock)$/, /(^|\/)\.env/, /^\.[^/]+$/, /^public\/_(headers|redirects)$/, /^knowledge\//];
const SECRETS = [/sk-ant-[A-Za-z0-9_-]{10,}/, /github_pat_[A-Za-z0-9_]{20,}/, /\bgh[pousr]_[A-Za-z0-9]{30,}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\bAKIA[0-9A-Z]{16}\b/];
const MAX_FILES = 10, MAX_BYTES = 100 * 1024;

export function normalisePath(raw) {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 200) return null;
  let p;
  try { p = decodeURIComponent(raw); } catch { return null; }
  if (/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]|[\u{E0000}-\u{E007F}]/u.test(p)) return null; // control, bidi, zero-width, tag chars
  p = p.normalize("NFC").replace(/\\/g, "/");
  if (p.startsWith("/") || /^[a-zA-Z]:/.test(p)) return null;
  const n = posix.normalize(p);
  if (n.startsWith("..") || n.split("/").includes("..")) return null;
  return n;
}

export function checkProposal(files) {
  const errors = [];
  if (!Array.isArray(files) || files.length === 0) return ["no files"];
  if (files.length > MAX_FILES) errors.push(`too many files (${files.length} > ${MAX_FILES})`);
  for (const f of files) {
    const p = normalisePath(f.path);
    if (!p) { errors.push(`invalid path: ${JSON.stringify(f.path)}`); continue; }
    if (DENY.some((re) => re.test(p))) { errors.push(`denied path: ${p}`); continue; }
    if (!ALLOW.some((re) => re.test(p))) { errors.push(`not on allow-list: ${p}`); continue; }
    const content = f.content ?? "";
    if (Buffer.byteLength(content) > MAX_BYTES) errors.push(`too large: ${p}`);
    if (SECRETS.some((re) => re.test(content))) errors.push(`looks like a secret in ${p}`);
  }
  return errors;
}

// ---- proof ----
const ok = checkProposal([{ path: "data/restaurants.json", content: "[]" }, { path: "docs/menu-notes.md", content: "# Notes" }]);
assert.deepEqual(ok, []);
const attacks = [
  "../netlify.toml", "docs/../../.env", "docs%2F..%2F..%2Fnetlify%2Ffunctions%2Fapprove.mjs", "/etc/passwd", "C:\\x",
  ".claude/agents/orchestrator.md", "CLAUDE.md", ".github/workflows/ci.yml", "netlify/functions/approve.mjs", "netlify.toml",
  "package.json", "public/_headers", "public/.env.local", "scripts/build-agents.mjs", "docs/\u202eevil.md", "docs/a\u{E0041}.md", "src/app.js",
];
for (const path of attacks) {
  const errs = checkProposal([{ path, content: "x" }]);
  console.log(`blocked ${JSON.stringify(path).padEnd(58)} -> ${errs[0]}`);
  assert.equal(errs.length, 1);
}
assert.match(checkProposal([{ path: "docs/x.md", content: "key: sk-ant-api03-AAAAAAAAAAAAAAAA" }])[0], /secret/);
assert.match(checkProposal([{ path: "docs/x.md", content: "github_pat_11ABCDEFG0123456789_abcdef" }])[0], /secret/);
assert.match(checkProposal(Array.from({ length: 11 }, (_, i) => ({ path: `docs/${i}.md`, content: "" })))[0], /too many/);
assert.match(checkProposal([{ path: "docs/big.md", content: "x".repeat(MAX_BYTES + 1) }])[0], /too large/);
console.log("OK 03-path-policy-and-secret-scan");
