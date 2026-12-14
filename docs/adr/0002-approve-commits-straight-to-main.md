# 0002. Approve in the Agent Console commits straight to main

## Status
accepted (project lead, 2026-12-14; decision D2 in `docs/README.md`)

## Context
Agents in the Agent Console can propose changes to a small set of paths (`public/**`, `data/restaurants.json`, `docs/**`, `tests/**`). A human must approve each proposal before anything reaches GitHub. Netlify continuous deployment builds every push to the production branch, so a commit to `main` is also a production deploy. A branch-and-preview flow (commit to `agent/<id>`, check the Deploy Preview, then promote) would add a second click and a merge step (`docs/04-agent-console-and-security.md` §4.6).

## Decision
We will commit an approved proposal directly to `main` as one atomic commit through the GitHub Git Data API, using the flow in the `github-commit-pipeline` skill: CAS the proposal from `pending` to `approving`, re-run every guardrail, check each file's `baseSha`, build one tree and one commit, and move `refs/heads/main` with `force: false`. The branch-and-preview variant stays documented as a future option and is not built now.

## Consequences
One click ships to production within minutes, which keeps the console simple. The server-side guardrails (allow-list, hard-deny list, path normalisation, size limits, secret scan, `baseSha` check, approve-once) and Netlify's instant rollback become the only safety net, so they are mandatory and must be tested to fail closed. A broken approval reaches users until someone rolls back in the Netlify UI and reverts the commit; ADR 0007 proposes a build gate to stop the worst cases at build time. If `main` ever gets branch protection that blocks direct pushes, this decision has to be revisited. Changing it needs the project lead.
