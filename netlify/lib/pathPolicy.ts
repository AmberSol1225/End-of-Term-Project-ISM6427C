// Server-side guardrail for every Agent Console proposal (owner: security-expert).
// Runs at propose time AND again at approve time (decision D2: Approve commits straight to `main`,
// so this file plus Netlify rollback is the whole safety net). Deny by default; fail closed.
//
// Sources: CLAUDE.md "Rules for every session" (allow-list and hard-deny), .claude/skills/proposal-guardrails,
// docs/04-agent-console-and-security.md §4.6, docs/security-supabase-auth.md §6 D-a/D-b and S20,
// knowledge/security-expert/examples/03-path-policy-and-secret-scan.mjs (ported and tightened).
//
// Paths are validated, never "repaired": normalisePath returns the input unchanged if it is already in
// canonical form, and null otherwise. No URL-decoding, no backslash conversion, no `..` collapsing, so
// there is no second interpretation for an attacker to aim at.

import { scanForSecrets } from "./secretScan.ts";

export type FileChange = { path: string; content: string | null }; // null = delete
export type PolicyResult =
  | { ok: true; changes: FileChange[] }
  | { ok: false; errors: { path: string; reason: string }[] };

export const MAX_FILES = 10;
export const MAX_BYTES = 100 * 1024;
export const MAX_PATH_LENGTH = 200;
const MAX_SEGMENT_LENGTH = 100;
/** Error `path` used for problems with the proposal as a whole. */
export const PROPOSAL = "(proposal)";

// ---------------------------------------------------------------------------------------------------
// Allow-list (CLAUDE.md). Matched case-sensitively on the canonical path: `PUBLIC/x` is not `public/x`.
const ALLOW: RegExp[] = [/^public\/./, /^data\/restaurants\.json$/, /^docs\/./, /^tests\/./];

// Hard-deny (CLAUDE.md), checked BEFORE the allow-list and on the lower-cased path, so it still wins if the
// allow-list is widened later and case tricks (`Netlify.toml`, `.Claude/`) fail on case-insensitive checkouts.
type DenyRule = { re: RegExp; reason: string };
const HARD_DENY: DenyRule[] = [
  { re: /^\.claude(\/|$)/, reason: "agent definitions and skills are hard-denied (.claude/**)" },
  { re: /(^|\/)claude(\.local)?\.md$/, reason: "CLAUDE.md files steer Claude Code and are hard-denied" },
  { re: /^knowledge(\/|$)/, reason: "agent reference notes are hard-denied (knowledge/**)" },
  { re: /^netlify\.toml$/, reason: "netlify.toml is hard-denied" },
  { re: /^netlify(\/|$)/, reason: "server code is hard-denied (netlify/**)" },
  { re: /^\.github(\/|$)/, reason: "CI configuration is hard-denied (.github/**)" },
  { re: /^scripts(\/|$)/, reason: "build scripts are hard-denied (scripts/**)" },
  {
    re: /(^|\/)(package\.json|package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?)$/,
    reason: "package manifests and lockfiles are hard-denied",
  },
  { re: /(^|\/)\.env/, reason: "environment files are hard-denied (.env*)" },
  { re: /(^|\/)\.[^/]*$|(^|\/)\.[^/]*\//, reason: "dotfiles and dot-directories are hard-denied" },
  { re: /^public\/_(headers|redirects)$/, reason: "Netlify header and redirect files are hard-denied" },
  { re: /^public\/vendor(\/|$)/, reason: "vendored libraries are hard-denied (public/vendor/**, ADR 0010)" },
];

// PENDING LEAD CONFIRMATION (docs/security-supabase-auth.md §6 D-a, proposed by security-expert 2026-12-14).
// These narrow the CLAUDE.md allow-list, so CLAUDE.md stays the source of truth until the project lead
// confirms D-a in writing. They are enforced now because denying more is the fail-closed direction:
// agent-written code here could read passwords or tokens as they are typed, or install a service worker
// that sees every Authorization header and outlives a Netlify rollback. If the lead rejects D-a, remove
// entries here (and their tests) in a reviewed Claude Code session; never from the Agent Console.
const PENDING_LEAD_DENY: DenyRule[] = [
  { re: /^public\/js\/auth(\.js|-pages\.js)$/, reason: "sign-in scripts are denied (D-a, pending lead confirmation)" },
  { re: /^public\/(auth|console)(\/|$)/, reason: "sign-in and console pages are denied (D-a, pending lead confirmation)" },
  { re: /^public\/js\/console(\/|$)/, reason: "console scripts are denied (D-a, pending lead confirmation)" },
  // docs/04 §4.6 also proposes these flat names for the console page and scripts.
  { re: /^public\/console[^/]*\.html?$/, reason: "console pages are denied (D-a, pending lead confirmation)" },
  { re: /^public\/js\/console[^/]*\.m?js$/, reason: "console scripts are denied (D-a, pending lead confirmation)" },
  { re: /^public\/reset-password(\/|\.html?$)/, reason: "password reset page is denied (D-a, pending lead confirmation)" },
  { re: /^public\/sw\.js$/, reason: "the service worker is denied (D-a, pending lead confirmation)" },
  // public/js/sw-register.js registers /sw.js with scope "/". If an agent could edit it, or add a new
  // script at the site root, it could register its own root-scoped service worker and bypass the sw.js
  // rule above (a worker's maximum scope is its own directory). security-expert addition to D-a.
  { re: /^public\/js\/sw-register\.js$/, reason: "service worker registration is denied (D-a, pending lead confirmation)" },
  { re: /^public\/[^/]+\.[cm]?js$/, reason: "scripts at the site root are denied: they could become root-scoped service workers (D-a, pending lead confirmation)" },
  { re: /^public\/manifest\.webmanifest$/, reason: "the web app manifest is denied (D-a, pending lead confirmation)" },
  // The console-only stylesheet styles the diff the human reviews before Approve. Agent-written CSS there
  // could hide diff lines (display:none on chosen rows), so a later malicious change is approved unseen.
  // security-expert addition to D-a (Wave C). Shared app.css/tokens.css stay open: see P1.
  { re: /^public\/css\/console\.css$/, reason: "the console stylesheet styles the review diff and is denied (D-a, pending lead confirmation)" },
  // The guardrail tests themselves: weakening them hides a later regression made by a human.
  { re: /^tests\/unit\/(pathpolicy|secretscan)\.test\.[cm]?[jt]s$/, reason: "guardrail tests are denied (pending lead confirmation)" },
];

// Windows reserved device names (with or without an extension): unsafe on a Windows checkout.
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;
// One path segment: ASCII letters, digits, dot, underscore, hyphen. This rejects by construction:
// spaces, `%` encodings, backslashes, `:` drive letters and streams, control/bidi/zero-width/tag
// characters, and Unicode look-alikes (`publіc` with a Cyrillic і).
const SEGMENT = /^[A-Za-z0-9._-]+$/;

/**
 * Return `p` if it is a safe, canonical, repository-relative POSIX path, else null.
 * Rejects: non-strings, empty, longer than 200 chars, absolute (`/x`), drive (`C:x`), backslashes,
 * `%` (any URL encoding, single or double), NUL and every other non-ASCII or control character,
 * empty segments (`a//b`, trailing `/`), `.` and `..` segments, segments ending in `.` (Windows strips
 * them: `netlify.toml.`), Windows device names, and `.lnk` shortcut names.
 * Symlinks and submodules cannot be seen from the name: use checkAgainstTree with the real tree.
 */
export function normalisePath(p: string): string | null {
  if (typeof p !== "string" || p.length === 0 || p.length > MAX_PATH_LENGTH) return null;
  if (p.startsWith("/")) return null;
  const segments = p.split("/");
  for (const seg of segments) {
    if (seg.length === 0 || seg.length > MAX_SEGMENT_LENGTH) return null;
    if (!SEGMENT.test(seg)) return null;
    if (seg === "." || seg === ".." || seg.endsWith(".")) return null;
    if (WINDOWS_RESERVED.test(seg)) return null;
    if (/\.lnk$/i.test(seg)) return null;
  }
  return p;
}

function denyReason(path: string): string | null {
  const lower = path.toLowerCase();
  for (const rule of HARD_DENY) if (rule.re.test(lower)) return rule.reason;
  for (const rule of PENDING_LEAD_DENY) if (rule.re.test(lower)) return rule.reason;
  return null;
}

// Trojan Source (bidi overrides/isolates) and Unicode tag characters (hidden prompt-injection text).
// Zero-width joiner U+200D is allowed: it is part of ordinary emoji sequences.
const HIDDEN_CHARS = /[‪-‮⁦-⁩]|\uDB40[\uDC00-\uDC7F]/;
// C0 controls except tab, LF, CR; plus DEL. Includes NUL.
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
// Lone UTF-16 surrogates cannot be encoded as UTF-8: TextEncoder would silently replace them.
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
// <script src="https://..."> or src="//..." in HTML: CSP `script-src 'self'` blocks it anyway; reject early.
// [^>]{0,2000} is bounded so that many unclosed "<script " tags cannot make the scan quadratic.
const EXTERNAL_SCRIPT = /<script\b[^>]{0,2000}?\bsrc\s{0,20}=\s{0,20}["']?\s{0,20}(?:[a-z][a-z0-9+.-]{0,30}:|\/\/|\\\\)/i;

function contentErrors(path: string, content: string): string[] {
  const errors: string[] = [];
  const bytes = new TextEncoder().encode(content).length;
  if (bytes > MAX_BYTES) errors.push(`file is too large (${bytes} bytes; the limit is ${MAX_BYTES})`);
  if (CONTROL_CHARS.test(content)) errors.push("file contains NUL or control characters (UTF-8 text only)");
  if (LONE_SURROGATE.test(content)) errors.push("file is not valid UTF-8 text");
  if (HIDDEN_CHARS.test(content)) errors.push("file contains hidden bidirectional or tag characters");
  // Scan only if the size is sane, to bound work; an oversize file is already rejected above.
  if (bytes <= MAX_BYTES) {
    const findings = scanForSecrets(content);
    if (findings.length > 0) {
      const names = [...new Set(findings.map((f) => f.pattern))].join(", ");
      errors.push(`file looks like it contains a secret (${names}); remove it before proposing`);
    }
  }
  const lower = path.toLowerCase();
  if (/\.(json|webmanifest)$/.test(lower) && bytes <= MAX_BYTES) {
    try {
      JSON.parse(content);
    } catch {
      errors.push("JSON file does not parse");
    }
  }
  if (/^public\/.*\.html?$/.test(lower) && EXTERNAL_SCRIPT.test(content)) {
    errors.push("HTML loads a script from another origin (only same-origin scripts are allowed)");
  }
  return errors;
}

/**
 * Validate a proposal. Returns every problem found (not just the first), each tied to the path it
 * concerns, or `{ok: true, changes}` with the validated paths. Order of checks per file:
 * path form -> hard-deny -> allow-list -> content (size, text, secrets, JSON, external scripts).
 * Error messages never contain file content or matched secret text.
 */
export function checkChanges(changes: FileChange[]): PolicyResult {
  const errors: { path: string; reason: string }[] = [];
  if (!Array.isArray(changes) || changes.length === 0) {
    return { ok: false, errors: [{ path: PROPOSAL, reason: "proposal has no file changes" }] };
  }
  if (changes.length > MAX_FILES) {
    // Stop here: bounds the work an oversized (possibly hostile) proposal can make us do.
    return { ok: false, errors: [{ path: PROPOSAL, reason: `too many files (${changes.length}; the limit is ${MAX_FILES})` }] };
  }

  const out: FileChange[] = [];
  const seen = new Set<string>();
  for (const change of changes) {
    const raw = change && typeof change === "object" ? (change as { path?: unknown }).path : undefined;
    // Echo a rejected path only if it holds no secret; JSON.stringify makes control characters visible.
    const shown =
      typeof raw !== "string" ? String(typeof raw)
      : scanForSecrets(raw.slice(0, 1000)).length > 0 ? "(path redacted: looks like a secret)"
      : JSON.stringify(raw.slice(0, MAX_PATH_LENGTH));
    if (!change || typeof change !== "object" || typeof raw !== "string") {
      errors.push({ path: shown, reason: "each change needs a string path" });
      continue;
    }
    // Secret scan on the path too (it is at most 200 ASCII chars once validated).
    const path = normalisePath(raw);
    if (path === null) {
      errors.push({ path: shown, reason: "invalid path (must be a plain relative path: no /, .., \\, %, spaces or special characters)" });
      continue;
    }
    if (scanForSecrets(path).length > 0) {
      errors.push({ path: PROPOSAL, reason: "a file path looks like it contains a secret" });
      continue;
    }
    // Duplicate paths, including ones that differ only by case (they collide on macOS/Windows checkouts).
    const key = path.toLowerCase();
    if (seen.has(key)) {
      errors.push({ path, reason: "the same path appears more than once (paths are compared case-insensitively)" });
      continue;
    }
    seen.add(key);

    const denied = denyReason(path);
    if (denied) {
      errors.push({ path, reason: denied });
      continue;
    }
    if (!ALLOW.some((re) => re.test(path))) {
      errors.push({ path, reason: "path is not on the allow-list (public/**, data/restaurants.json, docs/**, tests/**)" });
      continue;
    }

    const content = (change as { content?: unknown }).content;
    if (content === null) {
      out.push({ path, content: null }); // delete: path rules only
      continue;
    }
    if (typeof content !== "string") {
      errors.push({ path, reason: "content must be text, or null to delete the file" });
      continue;
    }
    for (const reason of contentErrors(path, content)) errors.push({ path, reason });
    out.push({ path, content });
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true, changes: out };
}

/**
 * Approve-time check against the real tree on `main` (from GET git/trees/main?recursive=1).
 * Rejects a change whose path, or any parent directory of it, is a symlink (mode 120000) or a
 * submodule (mode 160000 / type "commit") in the tree, and a change that would turn an existing
 * directory into a file. The name alone cannot show this, so the approve function must call it.
 */
export function checkAgainstTree(
  changes: FileChange[],
  tree: { path: string; mode: string; type: string }[],
): { path: string; reason: string }[] {
  const byPath = new Map(tree.map((e) => [e.path, e]));
  const errors: { path: string; reason: string }[] = [];
  for (const { path } of changes) {
    const parts = path.split("/");
    for (let i = 1; i <= parts.length; i++) {
      const entry = byPath.get(parts.slice(0, i).join("/"));
      if (!entry) continue;
      if (entry.mode === "120000") {
        errors.push({ path, reason: "path is or is inside a symlink in the repository" });
        break;
      }
      if (entry.mode === "160000" || entry.type === "commit") {
        errors.push({ path, reason: "path is or is inside a submodule" });
        break;
      }
      if (i === parts.length && entry.type === "tree") {
        errors.push({ path, reason: "path is an existing directory" });
        break;
      }
    }
  }
  return errors;
}
