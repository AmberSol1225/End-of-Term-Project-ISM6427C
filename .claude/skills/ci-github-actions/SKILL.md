---
name: ci-github-actions
description: The GitHub Actions workflow that runs lint, unit and e2e tests and secret checks on every push and pull request, and the rule that workflows stay out of the agents' reach. Use when creating or changing CI, or when CI fails.
---

# CI with GitHub Actions (owner: qa-engineer)

## Workflow: `.github/workflows/ci.yml`
Triggers: `push` and `pull_request` on `main`. Jobs (ubuntu-latest, Node LTS):
1. `npm ci`
2. `npx vitest run`
3. `node scripts/build-agents.mjs`, then **secret check**: fail if `public/**` contains `sk-ant-`, `github_pat_`, `ghp_`, or any system-prompt body text from `.claude/agents/*.md`.
4. `npx playwright install --with-deps chromium` then `npx playwright test --trace off` (served by `npx netlify dev` or a static server with mocked functions).
5. Upload Playwright and axe reports as artifacts on failure.
No secrets are needed in CI: Claude, GitHub and TheMealDB are all mocked.

## Relation to deploys
Netlify builds `main` independently of CI (decision D2: console approvals commit straight to `main`). So CI is a **report, not a gate**, for console commits. A red CI after an approval means: roll back in Netlify, then fix. Keep CI fast (target under 5 min) so the signal arrives quickly.

## Guardrails
- `.github/**` is hard-denied in the Agent Console, and the fine-grained PAT has no Workflows permission. Agents can never change CI from the console.
- Changes to the workflow are made in Claude Code sessions and reviewed by security-expert.
- Pin actions to a major version (`actions/checkout@v4`, `actions/setup-node@v4`), and give the job `permissions: contents: read`.
