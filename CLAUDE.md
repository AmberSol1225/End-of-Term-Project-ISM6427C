# TheMealDB South Florida PWA — team guide for Claude Code

A mobile-first Progressive Web App on Netlify: pick a South Florida restaurant, see its signature dishes, and cook a home version with **TheMealDB** recipes. An internal **Agent Console** lets the team chat with the agents below and approve their proposed changes. Research lives in `docs/` (start at `docs/README.md`).

## Decisions (project lead, 2026-12-14)
- **D1** Netlify Functions are the only server code (TheMealDB, Claude and GitHub calls, and the Supabase token and role check). No other servers. Supabase is a hosted third party, like Claude and GitHub.
- **D2** Approve in the Agent Console commits **straight to `main`** (production deploy).
- **D3** Netlify **Free plan** for now: no env-var scopes, approvals capped at 10/day. (Console sign-in is Supabase Auth, D5; the own password gate is superseded.)
- **D4** GitHub access through a **fine-grained personal access token**: this repository only, Contents read/write.
- **D5** (2026-12-14) Sign-in uses **Supabase Auth** (email + password, forgot password, "Continue with Google"), replacing our own console password gate. Only the Supabase project URL and **publishable** key are used, never the secret or `service_role` key. Roles live in `public.profiles` (default `user`); only `super_admin` may open the Agents page, chat or Approve (project lead, 2026-12-14; `admin` is a known role with no console access), and every Netlify Function checks the Bearer token and the role on every request. See ADR 0009 and `docs/security-supabase-auth.md`.

Do not change D1–D5 without the project lead.

## The team
Subagents are in `.claude/agents/`. Skills are in `.claude/skills/<name>/SKILL.md`, and each agent preloads its skills through its `skills:` field. The full role and skill map is in `docs/agent-console-and-security.md`. Each agent's name, model, the reason for that model, and its personality are in `docs/agent-brains.md`.

Each agent also has its own knowledge folder, `knowledge/<agent-name>/`. Its `docs/` holds reference notes from the official documentation, each with its source link. Its `examples/` holds 2–3 worked examples that were run, with their verified output in `examples/README.md`. Every agent file has a **Before you answer** section: read that folder first and prefer it over memory. The index and the commands to re-run every example are in `knowledge/README.md`.

| Agent | Name | Model | Job |
|---|---|---|---|
| `orchestrator` | Marisol | opus | Plans, delegates, runs experts in parallel, routes hand-offs, reports |
| `meta-agent` | Ivo | sonnet | Builds, evaluates and improves the agents and skills |
| `software-architect` | Teo | opus | Module boundaries, API contracts, dependencies, ADRs |
| `security-expert` | Vera | opus | Guardrails, console login, secrets; reviews risky changes |
| `agent-console-engineer` | Dax | opus | Console chat (Claude API), background jobs, Approve-to-commit |
| `mealdb-api-expert` | Basil | sonnet | TheMealDB client, normalising meals, the three scores |
| `restaurant-data-curator` | Lucía | haiku | `data/restaurants.json` with sourced dishes and recipe matches |
| `mobile-pwa-expert` | Kai | sonnet | Manifest, service worker, offline, iOS/Android install |
| `ui-designer-apple-liquid-glass` | Sable | sonnet | Visual design, tokens, Liquid Glass-style materials |
| `ux-designer-apple-hig` | Wren | sonnet | Flows, states, copy, accessibility reviews |
| `frontend-engineer` | Inés | sonnet | Pages and components in `public/` |
| `netlify-engineer` | Otis | sonnet | `netlify.toml`, functions config, Blobs, env vars, deploys |
| `qa-engineer` | Prue | sonnet | Tests, accessibility checks, CI, definition of done |
| `supabase-auth-engineer` | Mira | opus | Supabase Auth sign-in (email + password, Google, password reset), the `profiles` table with RLS, and the role gate every console function runs |

## How the team works
- **Start with the orchestrator.** Run `claude --agent orchestrator` to make it the main thread, or ask the main session to "use the orchestrator agent" for a goal. The orchestrator plans the work and delegates it to experts.
- **The orchestrator runs experts in parallel.** Tasks that do not depend on each other start in the same turn, as several subagent calls at once, and each gets its own set of files so they cannot conflict. Dependent tasks run in sequence, and the orchestrator passes each result into the next expert's prompt.
- **Agents hand work to each other through the orchestrator.** Experts cannot start other agents (`disallowedTools: Agent`). Every expert finishes with a HANDOFF block (status, summary, changed files, how it was verified, needs from others, risks). The orchestrator reads `Needs from others` and delegates those requests. The format is in `.claude/skills/orchestration-and-handoffs/SKILL.md`.
- **Review gates:** security-expert reviews auth (including all of Mira's work), secrets, Claude/GitHub functions and the path allow-list; qa-engineer verifies before anything is called done; Wren reviews user-facing flows for accessibility.
- **Escalate to the project lead** anything that changes D1–D5, spends money, changes credentials, deletes data or rewrites git history.

## Rules for every session
- Secrets (`ANTHROPIC_API_KEY`, `GITHUB_TOKEN`, `INTERNAL_SECRET`) live only in Netlify environment variables. Never put them in code, docs, agent files, skills, tests, logs or the browser. `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` are public by design but are still set only as Netlify env vars and reach the browser through `GET /api/config`. Never create, store or use a Supabase secret key (`sb_secret_…`) or the legacy `service_role` key anywhere in this project. The Google OAuth client secret and the SMTP password live only in the Supabase dashboard.
- The browser talks only to `/api/*`, with one exception (D5): supabase-js may call Supabase Auth at `https://<ref>.supabase.co/auth/v1/*`, and the browser is redirected to Google during "Continue with Google". The browser never reads or writes Supabase tables (it gets its role from `GET /api/me`). TheMealDB, Claude and GitHub are called only from Netlify Functions.
- Agent Console proposals may only change `public/**`, `data/restaurants.json`, `docs/**` and `tests/**`, and they are committed only after a human clicks Approve. `.claude/**`, `CLAUDE.md`, `knowledge/**`, `netlify.toml`, `netlify/**`, `.github/**`, `scripts/**`, `package.json` and lockfiles are hard-denied there. Change them in Claude Code sessions with human review.
- Credit TheMealDB on every recipe. Use no Apple fonts, symbols or assets.
- Tests mock TheMealDB, Claude, GitHub and Supabase. Run Playwright with `--trace off`. Never skip a test to get green.
- Cite the doc or official URL behind platform claims, and mark anything unverified.
