# 0003. Stay on the Netlify Free plan

## Status
accepted (project lead, 2026-12-14; decision D3 in `docs/README.md`). Partly superseded by 0009 (2026-12-14): the console password gate (`CONSOLE_PASSWORD_HASH`, session cookie, `SESSION_SECRET`, login lockout) is replaced by Supabase Auth. The Free-plan facts, the no-secrets-in-builds rule, the 1024 MB default and the daily approval cap still stand.

## Context
The project is a course project with no budget line for hosting. Background functions, Netlify Blobs and code-based rate limiting are available on the Free plan. Built-in password protection, environment-variable scopes and memory/vCPU tuning are Pro features (`docs/03-architecture.md` §3.3, `docs/04-agent-console-and-security.md` §4.7). Builds and function time draw on the plan's monthly credits, and every approval in the Agent Console triggers a production build (ADR 0002).

## Decision
We will stay on the Free plan. We will build our own password gate for the console (scrypt hash in `CONSOLE_PASSWORD_HASH`, signed `__Host-` session cookie, Origin check, login lockout; `console-auth` skill). We will treat every environment variable as visible to builds, so build scripts read, print and bundle no secrets. We will run functions at the default 1024 MB. We will cap approvals at `MAX_APPROVALS_PER_DAY` (default 10), counted in the Blobs key `counters/approvals:{yyyy-mm-dd}` (UTC).

## Consequences
There is no hosting cost, but the console gate is our own code and must be reviewed by security-expert and tested. Because there are no env-var scopes, any code that runs during the build can read every secret; this constrains what the build may execute (see ADR 0007 and `docs/security-review-2026-12-14.md`). The daily approval cap limits how fast agents can change the site. Someone must check credit usage in the Netlify UI weekly. Moving to Pro would unlock scopes and built-in protection and is a project-lead decision.
