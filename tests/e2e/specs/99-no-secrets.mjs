// Runs last. Nothing the stack produced during this run may contain a secret: not a response body or header,
// not a function log line, not the built public/** files. Also: no Supabase secret/service_role key anywhere in the repo.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { assert, equal } from "../lib/harness.mjs";

function walk(dir, skip, out = []) {
  for (const name of readdirSync(dir)) {
    if (skip.has(name)) continue;
    const p = join(dir, name);
    const s = statSync(p);
    if (s.isDirectory()) walk(p, skip, out);
    else if (s.size < 2_000_000) out.push(p);
  }
  return out;
}

export default function (t, ctx) {
  const secretValues = () => Object.entries(ctx.secrets).map(([k, v]) => [k, v]);

  t.test("no dummy secret (Anthropic key, GitHub token, INTERNAL_SECRET) appears in any response body or header the host sent", async () => {
    assert(ctx.host.responses.length > 50, `enough traffic recorded to mean something (${ctx.host.responses.length})`);
    for (const [name, value] of secretValues()) {
      const hit = ctx.host.responses.find((r) => r.body.includes(value) || JSON.stringify(r.headers).includes(value));
      equal(hit ? `${hit.method} ${hit.path} (${hit.status})` : null, null, `${name} leaked in a response`);
    }
  });

  t.test("no dummy secret appears in any function log line", async () => {
    assert(ctx.logs.length > 20, `function logs were captured (${ctx.logs.length} lines)`);
    for (const [name, value] of secretValues()) {
      const hit = ctx.logs.find((l) => l.includes(value));
      equal(hit ? hit.slice(0, 120) : null, null, `${name} leaked in a log line`);
    }
    const authHeaderLeak = ctx.logs.find((l) => /Bearer [A-Za-z0-9._-]{20,}/.test(l));
    equal(authHeaderLeak ? authHeaderLeak.slice(0, 120) : null, null, "an Authorization header value in a log line");
    const jwtLeak = ctx.logs.find((l) => /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\./.test(l));
    equal(jwtLeak ? jwtLeak.slice(0, 120) : null, null, "a JWT in a log line");
  });

  t.test("logs for denied requests carry the code and user id only (no token, no email)", async () => {
    const denied = ctx.logs.filter((l) => l.includes("auth_denied"));
    assert(denied.length > 10, `auth_denied lines present (${denied.length})`);
    for (const l of denied) {
      const o = JSON.parse(l);
      assert(["event", "route", "code", "sub", "detail"].every(Boolean) && Object.keys(o).every((k) => ["event", "route", "code", "sub", "detail"].includes(k)), `unexpected fields in ${l.slice(0, 100)}`);
      assert(!/@/.test(l), "no email in an auth log line");
    }
  });

  t.test("built public/** holds no secret, no Supabase secret or service_role key, and no agent system-prompt text", async () => {
    const files = walk(join(ctx.root, "public"), new Set());
    const bad = [];
    const patterns = [/sk-ant-/, /github_pat_/, /ghp_[A-Za-z0-9]{20,}/, /sb_secret_[A-Za-z0-9_-]{10,}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /AKIA[0-9A-Z]{16}/];
    for (const f of files) {
      if (/\.(png|ico|woff2?)$/.test(f)) continue;
      const text = readFileSync(f, "utf8");
      for (const p of patterns) if (p.test(text) && !f.endsWith("vendor/supabase.js")) bad.push(`${relative(ctx.root, f)} matches ${p}`);
      for (const [, jwt] of text.matchAll(/(eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]*)/g)) {
        const payload = Buffer.from(jwt.split(".")[1], "base64url").toString("utf8");
        if (/service_role/.test(payload)) bad.push(`${relative(ctx.root, f)} has a service_role JWT`);
      }
    }
    // distinctive lines from each agent's instructions must not be shipped to the browser
    const agentsDir = join(ctx.root, ".claude/agents");
    const corpus = files.filter((f) => /\.(html|js|css|json|webmanifest)$/.test(f) && !f.endsWith("vendor/supabase.js")).map((f) => [f, readFileSync(f, "utf8")]);
    for (const a of readdirSync(agentsDir).filter((f) => f.endsWith(".md"))) {
      const body = readFileSync(join(agentsDir, a), "utf8").split("\n---\n").slice(1).join("\n---\n");
      const lines = body.split("\n").map((l) => l.trim()).filter((l) => l.length >= 70 && !l.startsWith("|")).slice(0, 12);
      for (const line of lines) for (const [f, text] of corpus) if (text.includes(line)) bad.push(`${relative(ctx.root, f)} contains system-prompt text from ${a}`);
    }
    equal(bad.join("\n"), "", "secrets or prompts in public/**");
  });

  t.test("no Supabase secret key value or service_role JWT anywhere in the repository (patterns in scanners are not values)", async () => {
    const skip = new Set(["node_modules", ".git", ".build", "dist"]);
    const files = walk(ctx.root, skip).filter((f) => !/\.(png|ico|woff2?|lock)$/.test(f) && !/package-lock\.json$/.test(f));
    const bad = [];
    for (const f of files) {
      let text;
      try {
        text = readFileSync(f, "utf8");
      } catch {
        continue;
      }
      if (/sb_secret_[A-Za-z0-9_-]{20,}/.test(text)) bad.push(`${relative(ctx.root, f)}: sb_secret_ value`);
      for (const [, jwt] of text.matchAll(/(eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,})/g)) {
        try {
          if (/service_role/.test(Buffer.from(jwt.split(".")[1], "base64url").toString("utf8"))) bad.push(`${relative(ctx.root, f)}: service_role JWT`);
        } catch {
          /* not decodable */
        }
      }
    }
    equal(bad.join("\n"), "", "key values in the repository");
  });
}
