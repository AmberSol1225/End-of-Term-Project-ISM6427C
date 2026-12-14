---
name: architecture-and-adrs
description: The system architecture (static PWA + Netlify Functions + Netlify Blobs, no other servers), module boundaries, API contracts between front end and functions, and how decisions are recorded as short ADRs. Use when deciding structure, adding a function, dependency or data contract, or changing how parts talk to each other.
---

# Architecture and ADRs (owner: software-architect)

Background: `docs/03-architecture.md`. Decision D1: **Netlify Functions are the only server code**; no other servers, databases or hosting.

## Boundaries
| Part | Owns | Must not |
|---|---|---|
| `public/` (PWA) | UI, routing, SW, install UI | call third-party APIs, hold secrets |
| `netlify/functions/` | HTTP endpoints, all TheMealDB/Claude/GitHub calls | hold shared logic (put it in `netlify/lib`) |
| `netlify/lib/` | mealdb, scoring, auth (`requireRole`), roles (`CONSOLE_ROLES`), pathPolicy, blobs helpers, github client | import from `public/` |
| Netlify Blobs | jobs, proposals, counters, cache (no sessions: Supabase Auth, ADR 0009) | hold secrets |
| `data/restaurants.json` | curated content | contain code |
| `.claude/` | agents and skills (Claude Code) | be editable from the Agent Console |

## API contracts (JSON over `/api/*`)
| Route | Method | Auth | Response |
|---|---|---|---|
| `/api/restaurants` | GET | — | `{restaurants:[{slug,name,city,county,cuisine}]}` |
| `/api/restaurants/:slug` | GET | — | restaurant + `dishes[{name,nameLang,rank,idMeal,match,matchLabel}]` |
| `/api/meal/:id` | GET | — | normalised meal (see `themealdb-api`) |
| `/api/search?q=` | GET | — | `{meals:[{id,name,image}]}` |
| `/api/config` | GET | — | `{supabaseUrl, publishableKey}` (public values, ADR 0010) |
| `/api/me` | GET | user | `{id, email, role}` (any signed-in user; the browser never reads Supabase tables) |
| `/api/agents` | GET | console | from `agents.json` |
| `/api/agents/:slug/chat` | POST | console | SSE stream |
| `/api/agents/:slug/jobs` | POST | console | `{jobId}` |
| `/api/jobs/:id` | GET | console | job state |
| `/api/proposals/:id` | GET | console | proposal + diff inputs |
| `/api/proposals/:id/approve` / `reject` | POST | console | `{status, commitSha?, commitUrl?}` |
Auth column: `—` anonymous; `user` = valid Supabase token and a `profiles` row; `console` = `user` and `profiles.role` in `CONSOLE_ROLES` (`supabase-rls-and-roles`). There is no `/api/login` or `/api/logout`: sign-in and sign-out run in the browser with supabase-js.
Errors: `{error: "plain message", code}` with the right HTTP status. Contract changes need an ADR and updated tests.

## ADRs
`docs/adr/NNNN-title.md`, at most one page: **Context · Decision · Consequences · Status** (proposed/accepted/superseded). Decisions D1–D5 in `docs/README.md` are the first five. Write an ADR for: a new dependency, a new function or store, a contract change, any change to security boundaries.

## Dependency policy
Minimal. Runtime deps allowed now: `@netlify/functions`, `@netlify/blobs`, `@anthropic-ai/sdk`. Dev deps: `vitest`, `@playwright/test`, `@axe-core/playwright`, `netlify-cli`. Anything else needs an ADR (licence check in `attribution-and-licensing`).
