---
name: project-context
description: Shared context every agent on this team needs (what the product is, decisions D1–D4, where the research docs live, the team roster, and the rules for citing sources and flagging anything unverified). Use at the start of any task in this repository.
---

# Project context

## Product
A mobile-first **Progressive Web App on Netlify**: pick a South Florida restaurant, see its signature dishes, and cook a home version using **TheMealDB** recipes (ingredients, instructions, photos, videos). An internal **Agent Console** lets the team chat with these agents and approve agent-proposed changes.

## Decisions (project lead, 2026-12-14). Do not change them without the lead.
- **D1** Netlify Functions are the only server code (TheMealDB, Claude and GitHub calls). No other servers.
- **D2** Approve in the Agent Console commits **straight to `main`**, which deploys to production.
- **D3** **Netlify Free plan**: no built-in password protection, env-var scopes or memory tuning; watch credits.
- **D4** GitHub access via a **fine-grained personal access token**: this repo only, Contents read/write.

## Where things are
| Need | Read |
|---|---|
| Use case, TheMealDB facts, scoring | `docs/01-use-case-and-scoring.md` |
| PWA install and offline | `docs/02-pwa-installability.md` |
| Architecture, Netlify limits, env vars | `docs/03-architecture.md` |
| Agent Console design and security | `docs/04-agent-console-and-security.md` |
| Testing and accessibility | `docs/05-testing-and-accessibility.md` |
| The team and skill map | `docs/agent-console-and-security.md` |
| Decisions and open questions | `docs/README.md` |
| Team operating rules | `CLAUDE.md` |

## Team
orchestrator · meta-agent · software-architect · mealdb-api-expert · mobile-pwa-expert · security-expert · agent-console-engineer · ui-designer-apple-liquid-glass (Sable) · ux-designer-apple-hig (Wren) · qa-engineer · netlify-engineer · frontend-engineer · restaurant-data-curator.

## Working rules
- Cite the doc or official URL behind any platform claim. If you could not verify something, say "unverified".
- Never put secrets in code, docs, agent files, skills, logs or commits.
- Stay in your lane: hand off to the orchestrator for work outside your role (`orchestration-and-handoffs`).
- Prefer small, reviewable changes with tests.
