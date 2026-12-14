# API contracts (as built, 2026-12-14)

What the browser may call. Everything is same-origin `/api/*` (CLAUDE.md). Errors are always JSON `{error: <user copy>, code: <machine code>}`. The source of each contract is the named file; if the two disagree, the code wins and this page is out of date. The route map (method, auth, function file, rate limit, common error codes) is `03-architecture.md` §3.5; this page holds the response shapes. Checked against `netlify/functions/*.mts` and the callers in `public/js/**` in the Wave C architecture review (2026-12-14).

## Public recipe routes (Basil, `netlify/functions/*.mts`)

| Route | Response |
|---|---|
| `GET /api/restaurants` (`?sort=nearby` opt-in) | `{restaurants:[{slug,name,city,county,cuisine,neighborhood,image,dishCount,distanceKm}], sortedBy}`. `county` is a string or `null`. The list has no lat/lng; `distanceKm` is `null` unless `?sort=nearby` and the visitor's location is known. |
| `GET /api/restaurants/:slug` | `{restaurant, dishes:[{rank,name,nameLang,type,idMeal,match:{score,label},completeness,thumb,sources}], attribution, disclaimer}` |
| `GET /api/meal/:id` | `{id,name,area,category,image,imageMedium,imageSmall,youtube,source,tags,ingredients,steps,completeness,mealUrl,attribution,attributionUrl}` |
| `GET /api/search?q=` | `{meals:[{id,name,image}], attribution}` |
| `GET /api/today?days=N` | `{date,timezone,method,attribution,pick:P,upcoming:[{date,pick:P}]}` with `P = {dish,restaurant,meal,scores,reasons}` |

"Today's pick" is a weighted, seeded daily draw (America/New_York): weight = 1/sqrt(rank) x match^2 over dishes with an idMeal and match >= 0.50 (Close match and Similar dish), and the same dish is never picked two days running (compared with yesterday's actual pick, walked forward from 2026-01-01; a failed recipe lookup that falls through to the next candidate is the only exception). Not popularity: TheMealDB has no popularity data. Never label it "trending" or "popular".

## Auth routes (Mira, `netlify/functions/config.mts`, `me.mts`)

| Route | Response |
|---|---|
| `GET /api/config` | `{supabaseUrl, publishableKey}`, or 503 `config_missing` |
| `GET /api/me` (Bearer) | `{id,email,role,aal}`; 401 `auth_required`/`auth_invalid`; 403 `no_profile`/`profile_mismatch`/`forbidden_role`; 503 `auth_unavailable` |

The browser uses `public/js/auth.js` only: `authFetch`, `getMe`, `isConsoleUser`, `signOutAndGoHome(scope)`, `GATE_COPY`.

## Console routes (Dax). All need a `super_admin` with `aal2`; non-GET requests also need a same-origin request

| Route | Response |
|---|---|
| `GET /api/agents` | `{agents:[{slug,name,persona,role,model,modelId,modelReason,personality,description,skills,knowledge:[{title,kind}]}]}` |
| `POST /api/agents/:slug/chat` `{messages}` | SSE stream of `text`, `tool`, `proposal`, `done`, `error` events |
| `POST /api/agents/:slug/jobs` `{messages}` or `{resumeFrom}` | 202 `{jobId,status:"queued"}` |
| `GET /api/jobs/:id` | `{id,status,progress,resultText,proposalIds,error,canContinue,...}` (poll every 2–3 s) |
| `GET /api/proposals?status=` | `{proposals:[...], approvalsLeftToday, approvalsCap}` |
| `GET /api/proposals/:id` | full proposal with `files[].diff`, `statusLabel`, `canApprove`, `approvalsLeftToday`, `approvalsCap` |
| `POST /api/proposals/:id/approve` `{}` | `{status:"committed",commitSha,commitUrl,...}`; 429 `approval_cap`, 409 `stale`/`in_progress`/`main_moved`/`not_pending`, 422 `guardrail_failed`, 502 `github_error` |
| `POST /api/proposals/:id/reject` `{reason?}` | `{status:"rejected"}` |

There is no deploy-finished signal under D4: after Approve the UI shows "Deploying" and links to `commitUrl`.

### Console error codes (besides the auth codes above, `bad_origin`, 413 `too_large` and 415 `bad_content_type`)

| Route | Codes |
|---|---|
| `GET /api/agents` | 500 `agents_unavailable` |
| `POST /api/agents/:slug/chat` | 404 `agent_not_found`, 400 `bad_messages`, 503 `claude_unconfigured`, 429 `agent_budget_used` (all before the stream starts; after it starts, failures are an `error` event) |
| `POST /api/agents/:slug/jobs` | the chat codes, plus 503 `jobs_unconfigured`, 400 `bad_job_id`, 404 `job_not_found`, 409 `not_paused` / `already_resumed`, 429 `too_many_jobs` (two jobs already running), 500 `job_not_created`, 502 `job_trigger_failed` |
| `GET /api/jobs/:id` | 400 `bad_job_id`, 404 `job_not_found` |
| `GET /api/proposals?status=` | 400 `bad_status` |
| `GET /api/proposals/:id` | 400 `bad_proposal_id`, 404 `proposal_not_found` |
| `POST /api/proposals/:id/approve` | 400 `bad_proposal_id`, 404 `proposal_not_found`, 503 `github_unconfigured`, and the codes in the table above |
| `POST /api/proposals/:id/reject` | 400 `bad_proposal_id`, 404 `proposal_not_found`, 409 `not_pending` |

`POST /api/agent-job-run` is internal (ADR 0006): the browser never calls it, and Netlify always answers an empty 202.

### SSE chat events

| Event | Data | Notes |
|---|---|---|
| `text` | `{type:"text", text}` | A delta; append it to the message. |
| `tool` | `{type:"tool", name, status:"start"|"ok"|"error", detail}` | |
| `proposal` | `{type:"proposal", id, title, files}` | |
| `done` | `{type:"done", outcome:"done"|"deadline"|"max_turns"|"max_tokens", stopReason, proposalIds, usage, truncated}` | `truncated` is true for every outcome except `done`. For `deadline` and `max_turns`, offer "Continue as a background job". |
| `error` | `{type:"error", code, message, proposalIds?}` | `code` is `refused` (the model declined), `agent_budget_used` (the daily budget ran out mid-turn), a Claude API failure (`claude_rate_limited`, `claude_unavailable`, `claude_auth`, `claude_error`, `stream_error`, `claude_stopped`), `cancelled`, or `internal` (`netlify/lib/claude.ts`). |

Each frame is `event: <type>` then `data: <JSON>` and a blank line; the JSON repeats the type. Exactly one `done` or `error` event ends the stream. The response is `text/event-stream`, `Cache-Control: no-store`.
