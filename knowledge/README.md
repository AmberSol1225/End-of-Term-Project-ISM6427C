# Agent knowledge

Every agent in `.claude/agents/` has a folder here with the same name:

- **`docs/`**: reference notes taken from official documentation. Each note starts with its source links and the date it was read. Anything not confirmed is marked unverified.
- **`examples/`**: two or three small worked examples that show what good looks like. Every runnable example was run, and its verified output is in `examples/README.md`.

Each agent file has a **Before you answer** section: read every file in your knowledge folder first, and prefer it over memory. `knowledge/**` is on the Agent Console's hard-deny list (`.claude/skills/proposal-guardrails/SKILL.md`). Change it only in Claude Code sessions with human review.

| Agent | Docs from | Examples (all run) |
|---|---|---|
| [orchestrator](orchestrator/) | Anthropic *Building effective agents* and *multi-agent research system*; Claude Code sub-agents docs | Plan checker (parallel waves, disjoint files, review gates); HANDOFF parser and router |
| [meta-agent](meta-agent/) | Claude Code sub-agents and skills docs; Claude prompting best practices; Claude eval docs | Linter for agents, skills and knowledge; code-graded eval runner (before/after) |
| [software-architect](software-architect/) | Nygard's ADR post; adr.github.io; Netlify docs; RFC 9457 | API contract drift check; ADR linter; example ADR 0005 |
| [security-expert](security-expert/) | OWASP Session, Password Storage, CSRF, LLM Prompt Injection, Secrets cheat sheets; GitHub fine-grained token docs | scrypt password hash; signed session and CSRF/Origin checks; path policy and secret scan |
| [agent-console-engineer](agent-console-engineer/) | Claude API docs (Messages, models, streaming, tool use); GitHub REST (contents, git refs/commits) | SSE relay; tool-use loop; atomic multi-file GitHub commit |
| [supabase-auth-engineer](supabase-auth-engineer/) | Supabase Auth, API keys, JWT signing keys, RLS and RBAC guides (read from the `supabase/supabase` repo on GitHub, because supabase.com is blocked here); `jose` docs | `jose` token verification (21 cases); role gate with fixed 401/403/503 codes (25); `profiles` SQL with RLS on a throw-away Postgres (23, skipped if no Postgres binaries) |
| [mealdb-api-expert](mealdb-api-expert/) | TheMealDB API page and `AGENTS.md` | Recipe finder; what's-in-my-fridge; meal planner (recorded fixtures) |
| [restaurant-data-curator](restaurant-data-curator/) | schema.org Restaurant and MenuItem; JSON Schema object reference; TheMealDB area list | `restaurants.json` validator; cuisine → area mapping; schema.org JSON-LD |
| [mobile-pwa-expert](mobile-pwa-expert/) | MDN and web.dev (manifest, installability, install prompts, service worker lifecycle) | Manifest check; offline and install UI in Chromium |
| [ui-designer-apple-liquid-glass](ui-designer-apple-liquid-glass/) | Apple HIG (Materials, Color, Typography, Tab bars); WCAG 1.4.3 | Contrast check of tokens over glass; glass fallbacks (reduced transparency, more contrast, forced colours) |
| [ux-designer-apple-hig](ux-designer-apple-hig/) | Apple HIG (Tab bars, Sheets, Alerts, Accessibility); WCAG 2.5.8 | Copy and states lint; approve-dialog check (focus, Esc, 44 px, announcements) |
| [frontend-engineer](frontend-engineer/) | MDN (`innerHTML` safety, readable streams, `<dialog>`, browser compat) | Streaming chat client over fetch; chat page under a strict CSP |
| [netlify-engineer](netlify-engineer/) | Netlify docs (functions, limits, env vars, Blobs, headers, rate limits) | Function handler and config lint; `netlify.toml` check; Blobs conditional writes (approval cap) |
| [qa-engineer](qa-engineer/) | Playwright docs (mocking, emulation, service workers, accessibility, CI) | 14 Playwright tests on two phone profiles: mocks, empty and error states, XSS, axe, offline |

## Re-run everything
```bash
knowledge/run-all-examples.sh
```
Everything runs offline, and TheMealDB, Claude, GitHub and Supabase are fixtures or fakes, so no tokens are spent and nothing is written anywhere. The QA suite needs `@playwright/test` and `@axe-core/playwright`. Point `QA_NODE_MODULES` at a `node_modules` folder that has them, or the suite is reported as skipped. The supabase-auth-engineer examples need `jose`, which `run-all-examples.sh` installs with `npm ci` into that example folder only (gitignored; the repo root stays dependency-free), and example 03 needs Postgres server binaries (`initdb`, `pg_ctl`); without them it is reported as skipped. The browser examples use Playwright's Chromium. WebKit (real iOS Safari behaviour) is **not** covered here; use the real-device checklist in `docs/05-testing-and-accessibility.md`.

Last full run (2026-12-14): **32 passed, 0 failed, 1 skipped**: 32 example scripts (29 earlier ones plus the 3 supabase-auth-engineer ones). The 14-test QA suite was skipped in this run because `QA_NODE_MODULES` was not set; it last passed (14 of 14) on the earlier full run.
