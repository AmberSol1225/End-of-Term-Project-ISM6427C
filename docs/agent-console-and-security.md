# The agent team: roles and shared skills

> Decision recorded 2026-12-14. The product is a **TheMealDB recipe PWA on Netlify** (recipes with ingredients, instructions, photos and videos). **Netlify Functions are the only server code**: they make the TheMealDB, Claude and GitHub calls, and there are no other servers.
> Decisions D1–D4 (straight to `main`, Netlify Free plan, fine-grained PAT) are recorded in `docs/README.md`. D5 (Supabase Auth replaces the password gate; ADR 0009) adds the `supabase-auth-engineer`. The agents and skills below are built in `.claude/agents/` and `.claude/skills/`.
> This file defines who is on the agent team and which skills each agent needs, so the meta agent can write `.claude/agents/*.md` and `.claude/skills/*/SKILL.md` from it. Background research: `docs/01`–`05` (especially `04-agent-console-and-security.md` for the console's guardrails).

## 1. The roster

Eleven roles were required. Three more are added because this app cannot ship without them (reasons below the table).

| # | Agent (file slug) | Persona | Default model* | One-line job |
|---|---|---|---|---|
| 1 | `orchestrator` | **Marisol** | opus | Runs the team: turns goals into tasks, routes each to the right expert, tracks hand-offs and decides when something is "done". |
| 2 | `meta-agent` | **Ivo** | sonnet | Builds and improves the other agents: writes and tunes their definition files and skills, and runs evals when an agent underperforms. |
| 3 | `software-architect` | **Teo** | opus | Owns the system design: static site + Functions + Blobs boundaries, data contracts, folder layout and architecture decision records (ADRs). |
| 4 | `mealdb-api-expert` | **Basil** | sonnet | Owns everything TheMealDB: the API client, normalising meals, ingredient/measure pairing, match and completeness scoring, attribution. |
| 5 | `mobile-pwa-expert` | **Kai** | sonnet | Makes it a real phone app: manifest, icons, iOS/Android install flows, service worker and offline caching, update prompts, the Capacitor decision. |
| 6 | `security-expert` | **Vera** | opus | Keeps secrets out of the browser and agents inside their limits: guardrails, secrets, path allow-list, secret scan, CSP, rate and spend limits. |
| 7 | `agent-console-engineer` | **Dax** | opus | Builds the Agent Console: agent listing, streaming chat and background jobs on the Claude API, and the proposal → Approve → GitHub commit pipeline, all in Netlify Functions. |
| 8 | `ui-designer-apple-liquid-glass` | **Sable** | sonnet | Visual designer: an Apple-style "Liquid Glass" look (translucent layers, depth, type, colour, icons, motion) turned into design tokens and CSS. |
| 9 | `ux-designer-apple-hig` | **Wren** | sonnet | Experience designer: flows, navigation, states and accessibility following Apple's Human Interface Guidelines, adapted for a web app on iPhone and Android. |
| 10 | `qa-engineer` | **Prue** | sonnet | Proves it works: test plans, Vitest/Playwright/axe suites, fixtures and mocks, device checks, and security tests that must fail closed. |
| 11 | `netlify-engineer` | **Otis** | sonnet | Owns the platform: `netlify.toml`, functions config and limits, Blobs, env vars, headers and caching, deploys, previews, rollback. |
| 12 | `frontend-engineer` | **Inés** | sonnet | **Added.** Builds the screens in semantic HTML, CSS and ES modules from Sable's and Wren's specs, including the console's chat and diff views. |
| 13 | `restaurant-data-curator` | **Lucía** | haiku | **Added.** Builds and maintains `data/restaurants.json`: South Florida restaurants, their signature dishes, source links, and the dish → TheMealDB match. |
| 14 | `supabase-auth-engineer` | **Mira** | opus | **Added (D5).** Supabase Auth sign-in (email and password, Google, password reset), the `profiles` table with RLS, and the role gate every console function runs. |

\* Model aliases resolve to API ids as in doc 04: `opus` → `claude-opus-5-5`, `sonnet` → `claude-sonnet-5-5`, `haiku` → `claude-haiku-5-5`. Opus goes to the five roles where mistakes are costly (planning, architecture, security, the commit pipeline, and sign-in and roles). Sonnet goes to everyday engineering and design. Haiku goes to the small, well-defined curation job. The reasons, names and personalities are in [`agent-brains.md`](agent-brains.md).

**Why the two additions are really needed**
- **frontend-engineer:** the designers produce specs and tokens; the PWA expert owns the manifest and service worker. Without this role, nobody owns turning designs into working, accessible screens, and that work is the bulk of the code.
- **supabase-auth-engineer:** decision D5 replaces the single shared password with real accounts and roles. That work spans the Supabase Dashboard, SQL with Row Level Security, the browser sign-in pages and a check in every Netlify Function. A mistake lets the wrong person reach chat or Approve (which commits to `main`, D2), so it needs one owner who knows all four places and is always reviewed by security-expert. security-expert keeps the guardrails and reviews; Mira builds the sign-in and the role gate.
- **restaurant-data-curator:** research found TheMealDB has **no restaurants and no ratings** (doc 01). The restaurant → signature-dish data is the product's core content. It needs ongoing research, sourcing, trademark-safe wording and match checking, which is not an engineering job.

**Considered and not added:** a separate accessibility specialist (Wren designs for it and QA tests it), a DevOps/CI engineer (Netlify engineer and QA cover it), a code reviewer (architect, security and QA review), a technical writer (each owner documents their area and the orchestrator keeps the index), and a backend engineer (no servers beyond Functions; the specialists own each function).

## 2. Skills and who shares them

Each skill is a reusable body of knowledge. Most become a Claude Code skill file (`.claude/skills/<skill>/SKILL.md`) that several agents load. The **owner** writes and maintains the skill; the others use it.

### Product and data

| Skill | What it covers | Owner | Shared with |
|---|---|---|---|
| `themealdb-api` | v1 endpoints, test key `1` vs supporter key, lookup-before-show, ingredient/measure pairing, empty results, image sizes, attribution and meal links, safety wording (no allergen claims) | mealdb-api-expert | software-architect, frontend-engineer, mobile-pwa-expert, restaurant-data-curator, qa-engineer |
| `recipe-scoring` | The three separate scores (signature rank, match, recipe completeness), formulas, thresholds and honest labels | mealdb-api-expert | restaurant-data-curator, ux-designer-apple-hig, qa-engineer |
| `restaurant-data-curation` | `restaurants.json` schema, source links and "last checked" dates, choosing signature dishes, the no-scraping rule, mapping cuisines to TheMealDB areas | restaurant-data-curator | mealdb-api-expert, ux-designer-apple-hig, qa-engineer |
| `attribution-and-licensing` | TheMealDB credit, restaurant names without logos ("home-cook version"), the Creative Commons image flag, not shipping Apple-owned assets (fonts, SF Symbols) on the web | restaurant-data-curator | mealdb-api-expert, ui-designer-apple-liquid-glass, security-expert |

### Platform: Netlify

| Skill | What it covers | Owner | Shared with |
|---|---|---|---|
| `netlify-functions` | Modern `Request`/`Context` signature, `config` (path, method, `rateLimit`), 60 s / 6 MB / 20 MB limits, `context.geo`, `waitUntil`, env vars via `process.env` | netlify-engineer | agent-console-engineer, mealdb-api-expert, software-architect, security-expert, qa-engineer |
| `netlify-blobs` | Stores and keys, strong vs eventual consistency (60 s propagation), `onlyIfMatch`/`onlyIfNew`, size limits | netlify-engineer | agent-console-engineer, software-architect, security-expert, qa-engineer |
| `netlify-deploy-and-config` | `netlify.toml`, `included_files`, headers and CDN caching, env var setup, deploy previews, the build triggered by a push, rollback | netlify-engineer | software-architect, mobile-pwa-expert, security-expert, orchestrator |
| `long-running-agent-jobs` | Background functions (202, 15 min, 256 KB payload, retries after 1 and 2 min), idempotent jobs, progress in Blobs, polling, self-imposed deadline + checkpoint/resume | agent-console-engineer | netlify-engineer, software-architect, qa-engineer |

### Agent Console

| Skill | What it covers | Owner | Shared with |
|---|---|---|---|
| `claude-api` | `@anthropic-ai/sdk` from Functions, model ids and aliases, `output_config.effort`, streaming over SSE, the manual tool loop with `strict` tools, `stop_reason`/refusal handling and fallbacks, token budgets | agent-console-engineer | meta-agent, security-expert, qa-engineer |
| `github-commit-pipeline` | Fine-grained token for this repo (Contents read/write only), the Git Data API single atomic commit, the Contents API for single files, `baseSha` conflict check, commits straight to `main` (decision D2) | agent-console-engineer | security-expert, netlify-engineer, qa-engineer |
| `agent-definitions` | `.claude/agents/*.md` frontmatter (`name`, `description`, `tools`, `model`), system-prompt style, personas, tool limits, how the console parses and lists agents | meta-agent | orchestrator, agent-console-engineer, security-expert |
| `agent-evals` | Scripted test prompts per agent, pass/fail records, before/after comparison when a prompt changes, cost-aware runs | meta-agent | qa-engineer, security-expert, agent-console-engineer |

### Security

| Skill | What it covers | Owner | Shared with |
|---|---|---|---|
| `proposal-guardrails` | Deny-by-default path allow-list and hard-deny list, path normalisation, size limits, secret scan, treating repo/API/chat text as untrusted (prompt injection) | security-expert | agent-console-engineer, meta-agent, qa-engineer |
| `console-auth` | **Superseded by D5 / ADR 0009** (kept for history): the old password gate (scrypt hash in an env var), signed `__Host-` cookie, session revocation, CSRF/Origin checks, login lockout. Only the cookie-free ideas that still apply were carried over | security-expert | agent-console-engineer, frontend-engineer, qa-engineer |
| `supabase-auth` | Supabase email and password, Continue with Google (PKCE), forgot password, publishable key only (never a secret or `service_role` key), redirect URLs for Netlify, SMTP and rate limits, what the browser session means for XSS | supabase-auth-engineer | security-expert, frontend-engineer, netlify-engineer, qa-engineer, software-architect |
| `supabase-rls-and-roles` | `profiles` table and RLS, `CONSOLE_ROLES` in one file, verifying the token with `jose`, reading the role with the user's own token, fixed 401/403/503 codes, how the lead assigns `super_admin` | supabase-auth-engineer | security-expert, agent-console-engineer, qa-engineer, software-architect |
| `secrets-and-least-privilege` | Env vars only, nothing secret in the bundle or the `/api/agents` response, CSP, token expiry, log redaction, rate limits, Claude spend caps | security-expert | netlify-engineer, agent-console-engineer, software-architect, qa-engineer |

### Mobile, design and front end

| Skill | What it covers | Owner | Shared with |
|---|---|---|---|
| `pwa-installability` | Manifest members and icons, `apple-touch-icon`, Android install button vs the iOS Share-menu help sheet, standalone detection, safe areas, when to use Capacitor | mobile-pwa-expert | ux-designer-apple-hig, ui-designer-apple-liquid-glass, frontend-engineer, qa-engineer |
| `service-worker-offline` | Pre-cache shell, stale-while-revalidate for recipe APIs, capped image cache, "save for offline", never caching console routes, update toast | mobile-pwa-expert | frontend-engineer, security-expert, netlify-engineer, qa-engineer |
| `apple-hig-ux` | HIG patterns adapted to the web: tab bar, navigation stack, sheets, lists, empty/error/offline states, a kitchen-friendly recipe view, install help, console approve flow | ux-designer-apple-hig (Wren) | ui-designer-apple-liquid-glass, frontend-engineer, mobile-pwa-expert, agent-console-engineer |
| `liquid-glass-visual-design` | Translucent materials with CSS (`backdrop-filter`) and legible fallbacks, depth, a system-font type scale, colour tokens with contrast checks, motion, icons, `prefers-reduced-transparency` / `prefers-reduced-motion` | ui-designer-apple-liquid-glass (Sable) | ux-designer-apple-hig, frontend-engineer, mobile-pwa-expert |
| `accessibility-wcag22` | WCAG 2.2 AA rules from doc 05: semantics, alt text, 24 px targets, contrast, focus not hidden, reflow/zoom, live regions for chat, accessible login, `lang="es"` for Spanish dish names | ux-designer-apple-hig (Wren) | ui-designer-apple-liquid-glass, frontend-engineer, qa-engineer, mobile-pwa-expert |
| `frontend-implementation` | Semantic HTML, CSS custom properties from the tokens, ES modules, responsive phone-first layout, SSE chat client, diff view, no third-party scripts (CSP) | frontend-engineer | ui-designer-apple-liquid-glass, mobile-pwa-expert, agent-console-engineer |

### Engineering practice

| Skill | What it covers | Owner | Shared with |
|---|---|---|---|
| `architecture-and-adrs` | System diagram, module boundaries, API contracts between front end and Functions, short ADRs for each decision | software-architect | orchestrator, agent-console-engineer, netlify-engineer, security-expert |
| `testing-automation` | Vitest units, recorded TheMealDB fixtures, mocked Claude/GitHub, Playwright on phone viewports and offline, axe, Lighthouse CI, the real-device checklist | qa-engineer | **all builders:** mealdb-api-expert, mobile-pwa-expert, agent-console-engineer, netlify-engineer, frontend-engineer, security-expert |
| `ci-github-actions` | Workflow running lint, unit and e2e tests on push/PR, reports as artifacts, workflows kept out of the agents' reach | qa-engineer | netlify-engineer, security-expert |
| `orchestration-and-handoffs` | Breaking goals into tasks, choosing the agent, hand-off notes (what changed, where, how to verify), definition of done, status reports to the human lead | orchestrator | meta-agent, software-architect |
| `project-context` | The `docs/` research pack, decisions recorded so far, citing sources, flagging anything unverified | orchestrator | **all agents** |

## 3. Skills per agent (the same data, read by agent)

| Agent | Owns | Uses |
|---|---|---|
| orchestrator | orchestration-and-handoffs, project-context | agent-definitions, architecture-and-adrs, netlify-deploy-and-config |
| meta-agent | agent-definitions, agent-evals | claude-api, proposal-guardrails, orchestration-and-handoffs, project-context |
| software-architect | architecture-and-adrs | themealdb-api, netlify-functions, netlify-blobs, netlify-deploy-and-config, long-running-agent-jobs, secrets-and-least-privilege, supabase-auth, supabase-rls-and-roles, orchestration-and-handoffs, project-context |
| mealdb-api-expert | themealdb-api, recipe-scoring | restaurant-data-curation, attribution-and-licensing, netlify-functions, testing-automation, project-context |
| mobile-pwa-expert | pwa-installability, service-worker-offline | themealdb-api, netlify-deploy-and-config, apple-hig-ux, liquid-glass-visual-design, accessibility-wcag22, frontend-implementation, testing-automation, project-context |
| security-expert | proposal-guardrails, secrets-and-least-privilege (console-auth is superseded) | supabase-auth, supabase-rls-and-roles, console-auth, attribution-and-licensing, netlify-functions, netlify-blobs, netlify-deploy-and-config, claude-api, github-commit-pipeline, agent-definitions, agent-evals, service-worker-offline, architecture-and-adrs, testing-automation, ci-github-actions, project-context |
| agent-console-engineer | claude-api, github-commit-pipeline, long-running-agent-jobs | netlify-functions, netlify-blobs, agent-definitions, agent-evals, proposal-guardrails, supabase-rls-and-roles, console-auth, secrets-and-least-privilege, apple-hig-ux, frontend-implementation, architecture-and-adrs, testing-automation, project-context |
| ui-designer-apple-liquid-glass (Sable) | liquid-glass-visual-design | apple-hig-ux, accessibility-wcag22, pwa-installability, frontend-implementation, attribution-and-licensing, project-context |
| ux-designer-apple-hig (Wren) | apple-hig-ux, accessibility-wcag22 | liquid-glass-visual-design, pwa-installability, recipe-scoring, restaurant-data-curation, project-context |
| qa-engineer | testing-automation, ci-github-actions | nearly every other skill, to know what to test: themealdb-api, recipe-scoring, restaurant-data-curation, netlify-functions, netlify-blobs, long-running-agent-jobs, claude-api, github-commit-pipeline, agent-evals, proposal-guardrails, supabase-auth, supabase-rls-and-roles, console-auth, secrets-and-least-privilege, pwa-installability, service-worker-offline, accessibility-wcag22, project-context |
| netlify-engineer | netlify-functions, netlify-blobs, netlify-deploy-and-config | long-running-agent-jobs, supabase-auth, github-commit-pipeline, secrets-and-least-privilege, service-worker-offline, architecture-and-adrs, testing-automation, ci-github-actions, project-context |
| frontend-engineer | frontend-implementation | themealdb-api, pwa-installability, service-worker-offline, apple-hig-ux, liquid-glass-visual-design, accessibility-wcag22, supabase-auth, console-auth, testing-automation, project-context |
| restaurant-data-curator | restaurant-data-curation, attribution-and-licensing | themealdb-api, recipe-scoring, project-context |
| supabase-auth-engineer (Mira) | supabase-auth, supabase-rls-and-roles | secrets-and-least-privilege, netlify-functions, frontend-implementation, accessibility-wcag22, testing-automation, architecture-and-adrs, orchestration-and-handoffs, project-context |

## 4. How the team works through the lifecycle

| Phase | Lead | Main contributors | Output |
|---|---|---|---|
| Design | software-architect | Wren (flows), Sable (visuals), mobile-pwa-expert, security-expert (threat model), restaurant-data-curator (first restaurant list) | ADRs, API contracts, wireframes, design tokens, `restaurants.json` v1 |
| Build | orchestrator (assigns) | mealdb-api-expert, supabase-auth-engineer, frontend-engineer, mobile-pwa-expert, agent-console-engineer, netlify-engineer | Functions, screens, service worker, console |
| Test | qa-engineer | security-expert (guardrail and auth tests), Wren (accessibility review), every builder (their own unit tests) | Green CI, axe report, device checklist |
| Deploy | netlify-engineer | security-expert (env vars and token set up correctly), qa-engineer (smoke test on the deploy preview) | Production deploy, rollback plan |
| Run the Agent Console | orchestrator + human lead | agent-console-engineer (keeps it running), supabase-auth-engineer (sign-in and roles), security-expert (reviews limits), meta-agent (improves agents from what goes wrong) | Approved proposals → commits → redeploys |

**Two places agents work.** In Claude Code sessions, agents work on the whole repo and the human reviews through git. In the deployed Agent Console, every agent can only *propose* changes inside the allow-list in doc 04 (`public/**`, `data/restaurants.json`, `docs/**`, `tests/**`). So console proposals from the netlify-engineer, security-expert or meta-agent cannot touch `netlify.toml`, `netlify/**` or `.claude/**`. That is deliberate: changes to the platform, the guardrails or the agents themselves go through a Claude Code session and human review, never through one click in the console.
