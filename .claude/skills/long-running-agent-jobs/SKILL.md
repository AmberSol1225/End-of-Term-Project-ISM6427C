---
name: long-running-agent-jobs
description: How Agent Console jobs that outlast a 60-second function run on Netlify background functions (15 min), with idempotent jobs, progress in Blobs, browser polling and checkpoint/resume. Use when building or debugging agent jobs, background functions or the job status UI.
---

# Long-running agent jobs

Background: `docs/04-agent-console-and-security.md` §4.5. Netlify facts: a background function returns an **empty 202** at once, runs **≤ 15 min**, **cannot stream**, takes a **≤ 256 KB** request payload, and is **retried after 1 min, then 2 min** if it errors.

## Which mechanism
| Work | Use |
|---|---|
| Plain chat reply | Streaming function, server deadline about 50 s (`claude-api`) |
| Tool loop, reading files, drafting a proposal | Background job (this skill) |
| Longer than about 13 min | Checkpoint, then resume as a new job |

## Flow
1. `POST /api/agents/:slug/jobs` (sync, session required): create `agent-jobs/{jobId}` with `{status:"queued", agent, input, createdAt}` using `onlyIfNew`. Then `fetch(new URL("/api/agent-job-run", context.site.url), { method: "POST", body: JSON.stringify({ jobId }), headers: { "x-internal-sig": hmac(INTERNAL_SECRET, jobId) } })`. Return `{ jobId }`.
2. `agent-job-run` (`config.background = true`): verify the HMAC; load the job; **if status is not `queued` (or `paused` with a resume flag), return immediately**, which makes Netlify's retries harmless. CAS-set `running`.
3. Run the tool loop. After each model call or tool call, append a short human-readable progress line (≤ 120 chars) with `onlyIfMatch`.
4. **Own deadline:** at 13 min elapsed, or 15 tool turns, or the token budget used up, save `checkpoint` (the messages array) and set `status:"paused"` with a reason. The UI offers "Continue", which starts a new job from the checkpoint.
5. On success: `status:"done"`, `result` (final text), `proposalId` if `propose_changes` was called. On error: `status:"error"`, a short message (no stack traces with secrets).
6. Browser: `GET /api/jobs/:jobId` every 2 s, backing off to 5 s; stop at done/error/paused. Strong-consistency reads.

## Must-haves
- Pass **only the jobId** to the background function; inputs live in Blobs.
- Every step is safe to repeat (idempotent).
- Count tokens into `counters/tokens:{day}`; stop when over `CLAUDE_DAILY_TOKEN_BUDGET`.
- At most 2 running jobs at a time (count `running` jobs before starting).
- Tests: retry while `running` → no-op; deadline → `paused` with a checkpoint; bad HMAC → 401.
