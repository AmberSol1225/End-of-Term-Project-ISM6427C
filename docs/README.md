# Research docs: SoFlo Plates, South Florida dishes → home recipes (PWA on Netlify)

The app's name is **SoFlo Plates** (manifest `short_name`, page titles and the TOTP issuer). The repository keeps its original name.

Context pack for the expert agent team that will build the app. Researched on **2026-12-14**. Each topic file ends with its sources and says which were read in full, which only as search excerpts, and which still need checking.

| # | File | Answers |
|---|---|---|
| 1 | [01-use-case-and-scoring.md](01-use-case-and-scoring.md) | What the app does; **TheMealDB has no restaurants or ratings**, so where "top dishes" come from; the API facts; three separate scores (dish rank, match, recipe completeness) |
| 2 | [02-pwa-installability.md](02-pwa-installability.md) | Install requirements on iPhone vs Android; manifest; service-worker caching plan; when to use Capacitor instead |
| 3 | [03-architecture.md](03-architecture.md) | Static site + Netlify Functions + Netlify Blobs; function time and payload limits; `context.geo` and environment variables; redeploy flow |
| 4 | [04-agent-console-and-security.md](04-agent-console-and-security.md) | Agent Console: listing `.claude/agents`, chat through a function, propose → **Approve** → GitHub commit → Netlify redeploy; fine-grained token, path allow-list, rate limits; long jobs with background functions (sign-in is now Supabase Auth, D5) |
| 5 | [05-testing-and-accessibility.md](05-testing-and-accessibility.md) | Test pyramid, must-have security tests, WCAG 2.2 AA rules, CI |
| 6 | [06-build-plan.md](06-build-plan.md) | **Phased build plan** for the whole app: goal, owner agents, files and done-when per phase, which phases run in parallel, and the lead's Supabase setup phase |
| API | [api-contracts.md](api-contracts.md) | **What each `/api/*` route returns, as built**: response shapes, console error codes, SSE chat events (route map with auth and rate limits: doc 3 §3.5) |
| Auth | [security-supabase-auth.md](security-supabase-auth.md) | Supabase Auth security design: `public.profiles`, RLS SQL, role promotion (security-expert) |
| ADR | [adr/README.md](adr/README.md) | Architecture decision records: D1–D4 as ADRs 0001–0004, D5 as [ADR 0009](adr/0009-supabase-auth-replaces-console-password-gate.md); proposed 0006–0008 and 0010–0013 (0011: Today's pick is a seeded daily draw, not popularity) |
| Review | [security-review-2026-12-14.md](security-review-2026-12-14.md) | Security review of one-click Approve, secrets/login, ADRs 0006–0007; decisions needed from the lead |
| Team | [agent-console-and-security.md](agent-console-and-security.md) | **The agent team:** 14 agents (orchestrator, meta agent, architect, TheMealDB expert, PWA expert, security, agent-console engineer, Sable (UI), Wren (UX), QA, Netlify, front-end engineer, restaurant-data curator and Mira, the Supabase auth engineer), their one-line jobs, and which agents share each skill |
| Build | [`../CLAUDE.md`](../CLAUDE.md), `.claude/agents/`, `.claude/skills/` | The team as Claude Code project subagents (14) and project skills (28, one of them, `console-auth`, superseded), each agent wired to its skills with `skills:`; CLAUDE.md explains how the orchestrator runs experts in parallel and routes hand-offs |

## Key decisions at a glance

1. **TheMealDB is the recipe layer only.** Restaurant → signature-dish data is a **curated `data/restaurants.json`**, with sources, for the MVP. Google Places can add restaurant ratings later (paid; caching limits). Yelp starts at $229/month, so skip it. Never scrape.
2. **Label scores honestly:** "Signature dish" (curated), "Match" (how close the recipe is to the dish), "Recipe completeness" (computed from TheMealDB fields). Never call the last two a "rating".
3. **TheMealDB key `1`** is for development and educational use. An app-store release requires the supporter key. Keep the key in an env var and call TheMealDB through a function.
4. **PWA, not a native app**, for this project. iPhone users install by hand from the Share menu (no install prompt); Android gets an Install button. Capacitor only if an App Store listing or iOS push for every user becomes a requirement.
5. **Netlify limits shape the Agent Console:** synchronous and streaming functions stop at **60 s**; background functions run up to **15 min** (returns 202 at once, no streaming, payload ≤ 256 KB, auto-retried after 1 min and 2 min). Chat streams; tool-using jobs run in the background and report progress through **Netlify Blobs** (strong consistency) while the browser polls.
6. **Agents propose; humans commit.** The approve function re-checks a deny-by-default **path allow-list** (agents can never touch `netlify/**`, `netlify.toml`, `.claude/**`, `knowledge/**`, `.github/**`, `package.json`), runs a secret scan and a conflict check, then commits once through the GitHub API using a **fine-grained token for this repo only, with Contents: read/write only**. The push to `main` triggers the Netlify redeploy; Netlify rollback is the undo.
7. **No secrets in the browser:** the Anthropic key, GitHub token and `INTERNAL_SECRET` live only in Netlify env vars. Sign-in is **Supabase Auth** (email + password, Google; D5, ADR 0009). It uses only the project URL and the publishable key, which are public by design, and never the secret or `service_role` key. Every console function checks the user's Supabase access token and their role in `public.profiles` on every request. Only `super_admin` may use the console, and only with TOTP (`aal2`); `admin` is a known role with no console access (lead, 2026-12-14). The earlier own password gate (scrypt hash, signed cookie) is superseded.
8. **Claude models:** default `claude-opus-5-5`; agents may pick `sonnet` → `claude-sonnet-5-5` or `haiku` → `claude-haiku-5-5`. Control cost and latency with `output_config.effort` (do not send `budget_tokens` or disabled thinking to Opus 5.5), stream responses, handle `stop_reason: "refusal"`, and enforce a daily token budget plus a Claude Console spend limit.

## Decisions recorded (2026-12-14, project lead)

| # | Decision | What it means for the build |
|---|---|---|
| D1 | **Product:** a TheMealDB recipe PWA on Netlify (recipes with ingredients, instructions, photos and videos). **Netlify Functions are the only server code** and make the Claude and GitHub calls. No other servers. | Everything server-side is a Netlify Function, plus Netlify Blobs for state (doc 03). |
| D2 | **Approve commits straight to `main`.** | One click on Approve commits the proposal to `main`, and Netlify deploys it to production. No branch/Deploy Preview step. That makes the server-side guardrails in doc 04 §4.6 (allow-list, hard-deny list, secret scan, `baseSha` conflict check, approve-once) the only safety net besides Netlify's instant rollback, so they are mandatory and must be tested (doc 05). |
| D3 | **Stay on the Netlify Free plan for now.** | Background functions (15 min), Blobs and code-based rate limiting are available on Free. **Not available:** built-in password protection, env-var scopes, and memory/vCPU tuning (these are Pro features). So: the console needed its own sign-in (first our own password gate, now Supabase Auth per D5); every env var is visible to builds as well as functions, so build scripts must never print or bundle `process.env`; functions run with the 1024 MB default. Builds and function usage draw on the plan's monthly credits, and every approval triggers a production build, so cap approvals per day (default 10) and watch usage in the Netlify UI. |
| D4 | **GitHub access uses a fine-grained personal access token**, limited to this repository, with *Contents: Read and write* only and an expiry date. | Stored only as the Netlify env var `GITHUB_TOKEN`. No GitHub App for now. See doc 04 §4.7. |
| D5 | **Sign-in uses Supabase Auth** (email + password sign up, log in, log out, forgot password, and "Continue with Google"), replacing our own console password gate. Only the Supabase project URL and **publishable** key are used, never the secret or `service_role` key. Roles live in `public.profiles` (default `user`; RLS: read own row only, never change own role). Only `super_admin` may open the Agents page, chat or Approve; `admin` is a known role with no console access (narrowed by the lead on 2026-12-14 from `super_admin` and `admin`; `CONSOLE_ROLES` in `netlify/lib/roles.ts`). *(Added 2026-12-14 at the lead's request; [ADR 0009](adr/0009-supabase-auth-replaces-console-password-gate.md).)* | Every console function verifies `Authorization: Bearer <access_token>` and reads the role from `profiles` with the user's token on every request (ADR 0010). The browser may call **Supabase Auth only** (plus the Google redirect). It never reads Supabase tables and gets its role from `GET /api/me`. Supabase is a hosted third party like Claude and GitHub, so D1 holds. New: a Supabase account (Free tier: may pause after a week of inactivity; built-in email sender is team-only at 2/hour, so custom SMTP is required). Removed: `CONSOLE_PASSWORD_HASH`, `SESSION_SECRET`, the `sessions` store. Setup steps for the lead: [06-build-plan.md](06-build-plan.md) phase 1. |

## Agent knowledge folders

Each agent in `.claude/agents/` has its own `knowledge/<agent-name>/`. It holds `docs/`, reference notes taken from official documentation with source links, and `examples/`, small worked examples that were run, with their verified output. Agents read their folder before answering and prefer it over memory. See `knowledge/README.md`.

## Open questions for the team

- Should sign-up be open to anyone, or invite-only? Open sign-up is safe for the console, because new users get role `user`. But it costs email quota and invites spam accounts. Supabase can turn off new sign-ups (unverified setting name). Security-expert recommends invite-only at launch (`security-supabase-auth.md` §6 D-e), and the reset page already accepts invite links; the lead confirms (see `06-build-plan.md`).

- Which 10–30 restaurants go in the first `restaurants.json`, and who checks each source link?
- Is the GitHub repo public? If so, agent system prompts in `.claude/agents` are public too. That is fine, but keep secrets out of them.

## How this research was done

The cloud session that wrote these docs could not reach most websites directly (its network allows only package registries and GitHub). Official pages were read through the Firecrawl scraping/search connector instead: TheMealDB API page and `AGENTS.md`, the mcp-api.netlify.app directory, MDN's installability guide, Netlify's Functions overview/API/configuration/background/Blobs pages and the GitHub contents API page were read in full. Other Netlify pages were read as page summaries. Apple/WebKit, Google Places, Yelp, Capacitor, Playwright and the research papers were read only as search excerpts. Claude API facts come from the Claude API reference bundled with Claude Code (models and pricing cached 2026-11-03), with links to the live docs. Items marked "still to check" or "not fetched this session" in each file should be confirmed before they are relied on in code.
