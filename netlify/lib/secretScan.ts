// Secret scan for Agent Console proposals (owner: security-expert).
// Used by pathPolicy.checkChanges at propose time AND again at approve time.
// Sources: .claude/skills/proposal-guardrails (content rules), docs/security-supabase-auth.md §6 D-b,
// docs/04-agent-console-and-security.md §4.6, knowledge/security-expert/examples/03-path-policy-and-secret-scan.mjs.
//
// A Finding never carries the matched text, only the pattern name and offset, so callers can log or
// return it without echoing a secret (secrets-and-least-privilege: never log secret values).
//
// Limits (by design, documented for reviewers): this is a pattern scan, not a proof. It does not undo
// string escapes (`sk-ant-...`), concatenation or base64 wrapping. It exists to stop accidental
// pastes of real keys and tokens into a commit to `main` (D2), not a determined author.

export type Finding = { pattern: string; index: number };

type Rule = { name: string; re: RegExp; check?: (match: RegExpExecArray, text: string) => string | null };

// Every regex is global, linear (no nested quantifiers), and anchored on a literal prefix where possible.
const RULES: Rule[] = [
  // Anthropic API and admin keys: sk-ant-api03-..., sk-ant-admin01-...
  { name: "anthropic_key", re: /sk-ant-[A-Za-z0-9_-]{10,}/g },
  // GitHub fine-grained PAT (D4) and classic/OAuth/user/server/refresh tokens.
  { name: "github_pat", re: /github_pat_[A-Za-z0-9_]{20,}/g },
  { name: "github_token", re: /\bgh[pousr]_[A-Za-z0-9]{30,}/g },
  // Supabase secret key (D-b). sb_publishable_ is public by design and is NOT matched.
  { name: "supabase_secret_key", re: /sb_secret_[A-Za-z0-9_-]{10,}/g },
  // JWT-shaped strings (D-b): catches the legacy service_role/anon keys and pasted user access tokens.
  {
    name: "jwt",
    // The lookbehind makes a match start only at the beginning of a run, so a long run that is not a
    // JWT ("eyJeyJeyJ...") is scanned once, not once per position (was quadratic: 3.9 s on 100 KB).
    re: /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}(?:\.[A-Za-z0-9_-]*)?/g,
    check: (m) => (jwtRole(m[0]) === "service_role" ? "supabase_service_role_jwt" : "jwt"),
  },
  // PEM private keys (RSA, EC, OPENSSH, ENCRYPTED, PKCS#8) and PGP private key blocks.
  { name: "private_key", re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY(?: BLOCK)?-----/g },
  // AWS access key ids (long-term AKIA, temporary ASIA).
  { name: "aws_access_key_id", re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  // Slack tokens.
  { name: "slack_token", re: /\bxox[abposr]-[A-Za-z0-9-]{10,}/g },
  // Stripe live secret / restricted keys.
  { name: "stripe_live_key", re: /\b[rs]k_live_[A-Za-z0-9]{16,}/g },
  // Google API keys.
  { name: "google_api_key", re: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  // High-entropy value assigned to a key/token/secret/password-like name:
  //   apiKey = "...", "client_secret": "...", AUTH_TOKEN: ..., password='...'
  {
    name: "high_entropy_assignment",
    re: /(?:key|token|secret|passw(?:or)?d|pwd|credential|auth)[A-Za-z0-9_-]{0,40}["'`]?\s{0,5}[:=]\s{0,5}["'`]?([A-Za-z0-9+/=_-]{32,})/gi,
    check: (m) => {
      const value = m[1];
      if (value.startsWith("sb_publishable_")) return null; // public by design (D5)
      return looksRandom(value, 32) ? "high_entropy_assignment" : null;
    },
  },
  // Long high-entropy token with no keyword around it. Tuned to skip data URIs, SRI hashes,
  // git SHAs, UUIDs and long identifiers (see looksRandom and the context check).
  {
    name: "high_entropy_token",
    re: /[A-Za-z0-9+/_-]{40,}={0,2}/g,
    check: (m, text) => {
      const before = text.slice(Math.max(0, m.index - 8), m.index).toLowerCase();
      if (before.endsWith("base64,")) return null; // data: URIs (images, fonts)
      // The token class includes "-" and "_", so a known prefix is part of the match itself.
      if (/^sha(?:256|384|512)-/i.test(m[0])) return null; // Subresource Integrity hashes
      if (m[0].startsWith("sb_publishable_")) return null; // public by design (D5)
      const token = m[0].replace(/=+$/, "");
      // Slugs, repo names and URL paths are words joined by / - _ (e.g. Owner/End-of-Term-Project-X).
      // A random token has a long run without separators; require one of at least 20 chars.
      const longestRun = Math.max(...token.split(/[/+_-]/).map((s) => s.length));
      if (longestRun < 20) return null;
      return looksRandom(token, 40) && entropy(token) >= 4.5 ? "high_entropy_token" : null;
    },
  },
];

/** Shannon entropy in bits per character. */
function entropy(s: string): number {
  const counts = new Map<string, number>();
  for (const ch of s) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let h = 0;
  for (const n of counts.values()) {
    const p = n / s.length;
    h -= p * Math.log2(p);
  }
  return h;
}

/**
 * True when s looks like a random credential rather than code or prose.
 * Hex-only values (32+ chars, e.g. a 128/256-bit hex secret) need >= 3 bits/char and both digits and
 * letters; everything else needs upper case, lower case and >= 2 digits and >= 4 bits/char. That keeps
 * long camelCase identifiers, lowercase hex git SHAs next to non-secret names, slugs and words out.
 */
function looksRandom(s: string, minLen: number): boolean {
  if (s.length < minLen) return false;
  const digits = (s.match(/[0-9]/g) ?? []).length;
  if (/^[0-9a-fA-F]+$/.test(s)) return digits >= 2 && /[a-fA-F]/.test(s) && entropy(s) >= 3.0;
  return /[A-Z]/.test(s) && /[a-z]/.test(s) && digits >= 2 && entropy(s) >= 4.0;
}

/** Decode a JWT payload and return its `role` claim, or null. Never throws. */
function jwtRole(token: string): string | null {
  const payload = token.split(".")[1];
  if (!payload) return null;
  try {
    const json = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { role?: unknown };
    return typeof json.role === "string" ? json.role : null;
  } catch {
    return null;
  }
}

/**
 * Scan text for secrets. Returns one Finding per match (pattern name + character index), sorted by
 * index. An empty array means nothing matched. Never returns or logs the matched text.
 * Specific rules run first; a generic high-entropy hit that overlaps an already reported span is dropped,
 * so a GitHub token is reported once as github_pat, not also as high_entropy_token.
 */
export function scanForSecrets(text: string): Finding[] {
  if (typeof text !== "string" || text.length === 0) return [];
  const findings: Finding[] = [];
  const spans: Array<[number, number]> = [];
  for (const rule of RULES) {
    const re = new RegExp(rule.re.source, rule.re.flags); // fresh lastIndex per call: no shared state
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      if (m[0].length === 0) {
        re.lastIndex++;
        continue;
      }
      const name = rule.check ? rule.check(m, text) : rule.name;
      if (!name) continue;
      const start = m.index;
      const end = m.index + m[0].length;
      if (spans.some(([s, e]) => start < e && end > s)) continue;
      spans.push([start, end]);
      findings.push({ pattern: name, index: start });
    }
  }
  return findings.sort((a, b) => a.index - b.index);
}
