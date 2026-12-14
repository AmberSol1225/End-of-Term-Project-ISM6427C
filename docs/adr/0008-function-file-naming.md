# 0008. Function file naming

## Status
proposed (software-architect, 2026-12-14)

## Context
Two naming sets for the files in `netlify/functions/` were in use. `docs/03-architecture.md` §3.1 used `meals.mts`, `agent-job.mts`, `agent-job-status.mts`, `auth-login.mts` and others. The `long-running-agent-jobs` and `netlify-functions` skills, which agents preload, use `meal`, `agent-jobs`, `agent-job-run`, `job-status` and `login`. With `config.path`, the public URL comes from `path`, not the file name. The file name is still the function's name in Netlify logs and in the default `/.netlify/functions/<name>` URL, and it is what reviewers grep for. Two sets would lead to duplicate functions or tests that point at files that do not exist.

## Decision
We will name each function file after the resource in its route, in kebab-case, singular for a single item and plural for a collection. Background functions use `config.background = true`, not the `-background` file suffix. This keeps the names the skills already use. The full set is:

| File (`netlify/functions/`) | Route(s) |
|---|---|
| `restaurants.mts` | `GET /api/restaurants`, `GET /api/restaurants/:slug` |
| `meal.mts` | `GET /api/meal/:id` |
| `search.mts` | `GET /api/search?q=` |
| `today.mts` | `GET /api/today?days=` (ADR 0011) |
| `config.mts` | `GET /api/config` (ADR 0010) |
| `me.mts` | `GET /api/me` (ADR 0010) |
| `agents.mts` | `GET /api/agents` |
| `agent-chat.mts` | `POST /api/agents/:slug/chat` |
| `agent-jobs.mts` | `POST /api/agents/:slug/jobs` |
| `agent-job-run.mts` | `POST /api/agent-job-run` (internal, background; ADR 0006) |
| `job-status.mts` | `GET /api/jobs/:id` |
| `proposals-list.mts` | `GET /api/proposals?status=` |
| `proposal.mts` | `GET /api/proposals/:id` |
| `proposal-approve.mts` | `POST /api/proposals/:id/approve` |
| `proposal-reject.mts` | `POST /api/proposals/:id/reject` |

## Consequences
The docs and the skills agree, so no skill needs renaming. Approve and reject are separate files, so the function that holds `GITHUB_TOKEN` stays small and is easy to review. A new route means a new row here and in `docs/03` §3.5. The old names in `docs/03` §3.1 and `docs/04` §4.5 have been replaced. The proposed `GET /api/recipes` (example ADR 0005, which lives only in `knowledge/`) would become `recipes.mts` if accepted. Renaming a function later changes its log name, so treat renames as a contract change. On 2026-12-14 `login.mts` and `logout.mts` were removed and `config.mts` and `me.mts` added, following ADRs 0009 and 0010. The Wave C review (2026-12-14) added `today.mts` and `proposals-list.mts`, which were built without a row here. `proposals-list.mts` breaks the "plural for a collection" rule (that would be `proposals.mts`, one letter from `proposal.mts`); we keep the built name, because a rename changes the log name, and we allow a `-list` suffix for a collection route whose single-item file shares the resource name.
