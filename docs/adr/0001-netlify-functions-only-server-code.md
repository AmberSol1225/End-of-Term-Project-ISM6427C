# 0001. Netlify Functions are the only server code

## Status
accepted (project lead, 2026-12-14; decision D1 in `docs/README.md`)

## Context
The app is a mobile-first PWA that shows South Florida restaurants, their signature dishes and home-cook recipes from TheMealDB. An internal Agent Console also calls the Claude API and the GitHub REST API. Those calls need secrets (`ANTHROPIC_API_KEY`, `GITHUB_TOKEN`, optionally a TheMealDB supporter key), so they cannot run in the browser. The team is small, the hosting is Netlify, and every extra server, database or queue is one more thing to secure, pay for and operate. Netlify offers synchronous functions (60 s), streamed responses (20 MB, 60 s), background functions (15 min) and Netlify Blobs as a key/value store (`docs/03-architecture.md` §3.3–3.4).

## Decision
We will run all server-side code as Netlify Functions in `netlify/functions/`, with shared logic in `netlify/lib/`, and keep all state in Netlify Blobs. The browser will talk only to our own origin under `/api/*`. TheMealDB, Claude and GitHub will be called only from functions. We will not add any other server, database, queue or hosting provider without a new ADR accepted by the project lead.

## Consequences
Secrets stay server-side and the CSP can keep `connect-src 'self'`. There is one deploy pipeline and one place to look for server code. In exchange we inherit Netlify's hard limits: a 60-second synchronous limit (chat must stream and stop at about 50 s), 15 minutes for background jobs (long agent work must checkpoint, see ADR 0006), 256 KB background payloads, and eventually consistent Blobs unless we opt into strong reads. There is no relational database, so counters and approvals use conditional writes (`onlyIfNew`, `onlyIfMatch`). Function time and builds draw on the Free plan's credits (ADR 0003). Any new dependency, function or store still needs its own ADR.
