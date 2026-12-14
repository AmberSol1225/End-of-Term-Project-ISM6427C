#!/usr/bin/env node
// End-to-end runner: `npm run test:e2e` (= node tests/e2e/run.mjs [filter]).
//
//   1. starts the fake upstreams (Supabase, Claude, GitHub, TheMealDB), each on 127.0.0.1:<random port>;
//   2. starts tests/e2e/host.mjs, which runs the REAL netlify/functions/*.mts and serves public/;
//   3. runs tests/e2e/specs/*.mjs in file-name order (the API specs first, then the browser specs);
//   4. tears everything down and exits non-zero if any test failed.
//
// Optional first argument: only run tests whose "<spec> <name>" contains it (case-insensitive),
// e.g. `node tests/e2e/run.mjs api-`. Environment: E2E_KEEP=1 leaves the build dir for debugging.
// Nothing here touches the real internet: Claude, GitHub, TheMealDB and Supabase are all local fakes.
import { randomBytes } from "node:crypto";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { startClaude } from "../fakes/claude.mjs";
import { startGithub } from "../fakes/github.mjs";
import { startMealdb } from "../fakes/mealdb.mjs";
import { startSupabase } from "../fakes/supabase.mjs";
import { startHost } from "./host.mjs";
import { makeCtx } from "./lib/ctx.mjs";
import { Runner } from "./lib/harness.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "../..");
process.chdir(root); // functions read .claude/agents, data/ and knowledge/ relative to the repo root

const SPEC_SKIP = new Set(["smoke-public.mjs", "console-flow.mjs", "mock-console-server.mjs"]); // owned by the front-end builders

// ---- capture function logs (for the "no secret in any log" check) while still printing errors ----
const logs = [];
for (const level of ["log", "info", "warn", "error"]) {
  const orig = console[level].bind(console);
  console[level] = (...args) => {
    const line = args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" ");
    if (line.startsWith("{")) logs.push(line); // function log lines are JSON
    else orig(...args);
  };
}

const rand = (n = 16) => randomBytes(n).toString("hex");
// Dummy secrets: random at run time, so no secret-looking literal is committed. The tests assert none of
// these values ever appears in a response body, a response header or a log line.
const secrets = {
  anthropic: `dummy-anthropic-${rand()}`,
  github: `dummy-github-${rand()}`,
  internal: rand(20), // 40 chars, the function requires 32+
};

let stack = {};
let exitCode = 1;
try {
  const claude = await startClaude();
  const mealdb = await startMealdb(root);
  const supabase = await startSupabase();
  const repo = "test/repo";
  const github = await startGithub({ repo, token: secrets.github });
  stack = { claude, mealdb, supabase, github };

  const env = {
    SUPABASE_URL: supabase.url,
    SUPABASE_PUBLISHABLE_KEY: supabase.publishableKey,
    ANTHROPIC_API_KEY: secrets.anthropic,
    ANTHROPIC_BASE_URL: claude.url,
    GITHUB_TOKEN: secrets.github,
    GITHUB_REPO: repo,
    GITHUB_API_URL: github.url,
    MEALDB_BASE_URL: mealdb.url,
    INTERNAL_SECRET: secrets.internal,
    MAX_APPROVALS_PER_DAY: "10",
    CLAUDE_DAILY_TOKEN_BUDGET: "1000000000",
  };
  const host = await startHost({ root, supabaseUrl: supabase.url, env });
  stack.host = host;
  console.warn = console.warn; // (kept: log capture above already routes JSON lines)

  // readiness: /api/config touches no upstream
  for (let i = 0; ; i++) {
    const r = await fetch(host.url + "/api/config").catch(() => null);
    if (r?.status === 200) break;
    if (i > 50) throw new Error("host did not become ready");
    await new Promise((r) => setTimeout(r, 100));
  }
  process.stdout.write(`e2e host ${host.url} | supabase ${supabase.url} | claude ${claude.url} | github ${github.url} | mealdb ${mealdb.url}\n`);
  process.stdout.write(`functions: ${host.routes.map((r) => r.name).filter((v, i, a) => a.indexOf(v) === i).length} loaded\n`);

  const ctx = makeCtx({ root, host, supabase, claude, github, mealdb, secrets, logs });
  stack.ctx = ctx;
  const runner = new Runner({ filter: process.argv[2] ?? null });
  const specs = readdirSync(join(here, "specs")).filter((f) => f.endsWith(".mjs") && !SPEC_SKIP.has(f)).sort();
  for (const f of specs) {
    const mod = await import(pathToFileURL(join(here, "specs", f)).href);
    await mod.default(runner.api(f.replace(/\.mjs$/, "")), ctx);
  }
  const results = await runner.run();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length} passed, ${failed.length} failed, ${results.length} total`);
  if (failed.length) for (const f of failed) console.log(`  FAILED ${f.spec} > ${f.name}`);
  exitCode = failed.length ? 1 : 0;
} catch (e) {
  console.log("e2e harness error:", e?.stack ?? e);
  exitCode = 2;
} finally {
  await stack.ctx?.browser?.close().catch(() => {});
  for (const k of ["host", "claude", "mealdb", "supabase", "github"]) await stack[k]?.close?.().catch(() => {});
}
process.exit(exitCode);
