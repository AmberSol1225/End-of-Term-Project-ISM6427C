# Security review, 2026-12-14: one-click Approve, secrets and login, ADRs 0006–0007

> Lane: security-expert (Vera). **Not an independent review.** The orchestrator wrote it in Vera's lane because subagents could not be started in this session. Before ADR 0006 or 0007 is accepted, re-run this review with the real agent (`claude --agent security-expert`).
> Inputs: `docs/adr/0002`–`0004`, `0006`–`0008`, `docs/03-architecture.md` §3.2–3.6, `docs/04-agent-console-and-security.md` §4.5–4.7, the `proposal-guardrails`, `github-commit-pipeline`, `console-auth`, `secrets-and-least-privilege`, `long-running-agent-jobs` and `ci-github-actions` skills, and `knowledge/security-expert/docs/`. There is no code yet, so this reviews the design only.

## Verdict

| Item | Verdict |
|---|---|
| Risk 1: one-click Approve to production (ADR 0002) | Acceptable **with** the fixes in §1 (two medium, one low) |
| ADR 0007, build gate | **Blocked as written.** It would run agent-writable code next to every secret. The lead picks an option in §2 |
| ADR 0006, HMAC job-run route | Acceptable with the implementation requirements in §3 |
| Risk 2: secrets and login | Acceptable with the fixes in §4. One skill gives a weak scrypt setting and a hash format that does not match our verifier |

## 1. Risk 1: one-click Approve to production

| Control | Status | Finding / required change | Severity |
|---|---|---|---|
| Guardrails re-run at approve time | OK | `proposal-guardrails` and `github-commit-pipeline` step 2 re-run every check on the stored files; the stored check result is never trusted. | — |
| CAS `pending → approving` (`onlyIfMatch`) | OK | Double clicks commit once (`knowledge/netlify-engineer/examples/03-blobs-conditional-writes.mjs`). | — |
| Approve exactly what the human saw | **Gap** | OWASP: "The execution component must verify approval for the exact action" (`knowledge/security-expert/docs/04`). Make proposals immutable after creation (`onlyIfNew`; later writes may change only `status`, `commitSha`, `error`, `decidedAt`). The approve request carries a SHA-256 of the files the diff view showed, and the server rejects a mismatch with 409. | Medium |
| `baseSha` conflict check | **Gap in order** | The pipeline checks each file's `sha` on `main` (step 3) and then reads `headSha` (step 4.1). If `main` moves between the two, the tree is built on a head that was never checked. Read `headSha` first, check the blob SHAs **at that commit** (`contents?ref=<headSha>`), build on it, and keep `PATCH … force:false`. | Medium |
| Atomic commit (Git Data API, ref moves last) | OK | No half-commits. The Git Data field names were not re-fetched (skill note); confirm at implementation. | — |
| No Workflows permission on the PAT | OK | It is a second lock behind the hard-deny of `.github/**` (ADR 0004). | — |
| 10 approvals a day | **Race** | The pipeline checks the cap at step 1 and increments at step 5, so two different proposals approved at the same time at 9/10 both commit. **Reserve the slot first** with a CAS increment of `counters/approvals:{yyyy-mm-dd}` (UTC) before any GitHub call, as in netlify-engineer example 03. Do not refund on failure; a failed attempt still used a build. | Low (it caps cost, not access) |
| ADR 0007 build gate | See §2 | — | — |
| Rollback | OK, manual | Netlify "Publish deploy" on the last good deploy, then a git revert (`netlify-deploy-and-config`). Rehearse once before launch. | — |

## 2. ADR 0007, build gate: blocking finding

**Problem.** On the Free plan every environment variable, including `ANTHROPIC_API_KEY`, `GITHUB_TOKEN`, `SESSION_SECRET` and `INTERNAL_SECRET`, is present in the build (ADR 0003, `docs/03` §3.3). `tests/**` is on the Agent Console allow-list (CLAUDE.md, `proposal-guardrails`). If the Netlify build runs `npm run test:unit`, an approved proposal that adds `tests/unit/x.test.mjs` runs arbitrary JavaScript in the build. That code can read every secret and send it anywhere. The human approver would have to spot it in a diff, and prompt injection (`docs/04` §4.4) makes such a proposal plausible. Wrapping the command in `env -i` is not a reliable fix: a child process can often read its parent's environment through `/proc`. That is unverified for Netlify's build image, so do not rely on it.

`scripts/validate-data.mjs` is safe to run: `scripts/**` is hard-denied, and it only `JSON.parse`s `data/restaurants.json`.

**Options for the project lead (pick one):**
- **B (recommended now):** the Netlify build runs only `node scripts/validate-data.mjs && node scripts/build-agents.mjs`. Unit and e2e tests run in GitHub Actions, which holds no secrets (`ci-github-actions`: "No secrets are needed in CI"). Bad data still fails the build. Failing tests show up in CI after the deploy instead of blocking it. No rule changes.
- **A:** keep the tests in the build, but narrow the console allow-list from `tests/**` to `tests/e2e/**` and `tests/fixtures/**`. Make `tests/unit/**` and any `vitest.config.*` human-only (hard-deny), and pin Vitest's `include` to `tests/unit/**`. This changes CLAUDE.md, the `proposal-guardrails` skill and `docs/04` §4.6, so it needs the lead and a Claude Code session.
- **C:** move to Pro for env-var scopes, so secrets are not in the build. This costs money and changes D3. Not recommended now.

Any later build step that loads agent-writable files as **code** (a bundler config, a plugin, a test file) re-opens this hole. Add that rule to the ADR 0007 decision when it is revised.

## 3. ADR 0006: `/api/agent-job-run` (HMAC with `INTERNAL_SECRET`)

The design is sound: only `{jobId}` crosses the wire, the job lives in Blobs, the MAC binds the `jobId` and a timestamp, and the status check makes Netlify retries and replays no-ops. Implementation requirements:

1. **Never throw on bad input.** Netlify retries a background invocation that errors (after 1 min, then 2 min), so a thrown error turns one bad call into three. Log a reason code and return.
2. **Check lengths before `timingSafeEqual`.** It throws when the buffers differ in length, which would be a throw (point 1). Decode the header, compare lengths, then compare in constant time.
3. **Tests assert "no state change", not 401.** A background function always answers `202` before our code runs. Fix the `long-running-agent-jobs` skill line "bad HMAC → 401" (needs a Claude Code session).
4. **Reject bodies over 1 KB** before parsing; validate `jobId` as a UUID; re-validate the agent slug (`^[a-z0-9-]+$` and an existing file) from the stored job.
5. **Build the trigger URL from `process.env.URL` or `context.site.url`,** never from request headers, so the signed request cannot be steered to another host.
6. **Never log** `x-internal-sig`, `x-internal-ts` together with the body, or the secret.
7. **Cost of spam:** unauthenticated calls still cost an invocation each against Free-plan credits. Add `config.rateLimit` if Netlify supports it on background functions (**unverified**); otherwise watch usage weekly (D3).
8. **Rotation:** rotating `INTERNAL_SECRET` needs a redeploy, and triggers in flight will fail and leave jobs `queued`. The job UI needs a "Retry" for a job that has stayed `queued` for over 60 s.
9. **Key separation:** `INTERNAL_SECRET` must differ from `SESSION_SECRET` (already in ADR 0006).

## 4. Risk 2: secrets and login

| Control | Status | Finding / required change | Severity |
|---|---|---|---|
| Build scripts read no secrets | OK in design | Add a CI check that fails if `scripts/**` reads any `process.env.X` outside a short allow-list (`URL`, `CONTEXT`, `NODE_ENV`). See §2 for test code in the build. | — |
| CI secret grep | **Contradiction** | `secrets-and-least-privilege` says CI greps for "the env var names' values", but CI has no secret values by design. Grep built output and the repo for patterns (`sk-ant-`, `github_pat_`, `ghp_`, `gho_`, `AKIA…`, `-----BEGIN … PRIVATE KEY-----`, `xox[baprs]-`), and for secret names assigned in `netlify.toml`. Update the skill wording. | Low |
| scrypt for `CONSOLE_PASSWORD_HASH` | **Weak in one skill** | The `console-auth` skill's one-liner uses N=16384 (2^14), r=8, p=1 and stores N itself (`scrypt$16384$…`). OWASP's minimum is N=2^17, r=8, p=1, or N=2^14 with p=5. The security-expert knowledge (`docs/02-password-storage.md`, `examples/01-password-hash.mjs`) uses N=2^17 and stores **log2 N** (`scrypt$17$…`). A hash made with the skill's command would be weaker and would not parse in our verifier. Change the skill to N=2^17 with `maxmem` of at least 256 MiB and the `scrypt$17$8$1$…` format. Read the password from a prompt, not argv, so it stays out of shell history. | **Medium** |
| `__Host-console` cookie | OK | `HttpOnly; Secure; SameSite=Strict; Path=/`, no `Domain`, 8 h, session in Blobs so logout revokes it. | — |
| Origin / CSRF check | **Partial** | `console-auth` checks `Origin` only. Our knowledge (`docs/03-csrf-and-origin-checks.md`, OWASP) puts `Sec-Fetch-Site: same-origin` first, with `Origin` as the required fallback, plus a JSON content type. Align the skill. | Low |
| Login lockout | OK, with an addition | Keys `login:{ip}:{hour}` hold raw IPs. Key on an HMAC of the IP instead, to keep less personal data (`docs/03` §3.3: do not store IP beyond rate limiting). A per-IP lockout does not stop a spread-out attack, so add a global failure counter (for example 100 failures an hour locks login for everyone for 15 min). The real defence is a long random console password from a password manager. | Low |
| PAT scope and expiry (ADR 0004) | OK | This repo only, Contents read/write, no Workflows, expiry 90 days or less. On a GitHub `401`, approve answers "GitHub token expired or revoked" and leaves the proposal `pending`. | — |
| Claude spend | **Lead action** | A dedicated Claude Console workspace with a monthly spend limit must be set by the lead (money). `CLAUDE_DAILY_TOKEN_BUDGET` is counted after each call, so parallel calls can overshoot by up to (calls in flight × `max_tokens`). Reserve `max_tokens` before the call and settle it afterwards. The budget's value is a lead decision. | Low |
| Secret values in docs | OK | `grep` over `docs/` for key patterns found none (see qa-engineer's check). | — |

## 5. Decisions and actions for the project lead

1. **ADR 0007:** choose option B (recommended), A or C in §2. Until then ADR 0007 stays `proposed`.
2. **Claude spend:** set the workspace spend limit and the value of `CLAUDE_DAILY_TOKEN_BUDGET`.
3. **Skill fixes** (Claude Code session, meta-agent with human review): `console-auth` scrypt settings and format (§4), `console-auth` `Sec-Fetch-Site` (§4), `long-running-agent-jobs` "bad HMAC → 401" (§3), `secrets-and-least-privilege` CI grep wording (§4), `github-commit-pipeline` step order and cap reservation (§1).
4. Re-run this review with the real security-expert agent before accepting ADR 0006 or 0007.

## Addendum, 2026-12-14 (later the same day): Supabase Auth replaces the password gate

> Lane: security-expert (Vera), run as the real agent. Input: ADR 0009 (D5), ADR 0010 (proposed), `knowledge/supabase-auth-engineer/examples/lib/*`. Full design: `docs/security-supabase-auth.md`. Pre-deploy conditions P1–P8: `docs/04-agent-console-and-security.md` §4.7.
> Note: the brief for this addendum referred to an earlier High finding on same-origin JS, to conditions "P1–P7", and to findings on fork builds and docs injection. None of these is recorded in this file or anywhere else in the repository (checked on every branch). They are recorded here for the first time, and the condition list is now P1–P8.

**Now moot (removed with the password gate):** the weak scrypt setting and hash-format mismatch in the `console-auth` skill (§4, Medium); the `__Host-console` cookie review; session-id hashing in Blobs; the login-lockout IP-hashing and global-counter items (§4, Low). The `console-auth` skill must be rewritten for Supabase (meta-agent), not patched. Still valid: the CI grep wording (§4), the `Sec-Fetch-Site`/`Origin` check (now defence in depth for Bearer requests), §1, §2 and §3.

**Still open, re-rated:**

| Finding | Severity | Status after Supabase |
|---|---|---|
| **Agent-written same-origin JS.** `public/**` is on the Console allow-list and is served from the same origin as the console and the sign-in pages. An approved script can drive the console as the logged-in human. With Supabase it can also read the session from web storage and send the access token and the never-expiring refresh token off-site by navigation, which CSP cannot block. That gives persistent access to the account that approves production commits (D2). | **High** (worse than before: theft, not just misuse) | Open. P1: hard-deny the auth/console pages, `public/vendor/**` and `public/sw.js` (a malicious service worker sees every `Authorization` header and outlives a rollback), **and** move the console to its own origin, or obtain the lead's written risk acceptance. Interim: `sessionStorage`, `aal2`, CSP `form-action 'self'`, exact `connect-src`. |
| **Fork / deploy-preview builds.** On the Free plan every env var is in every build (D3). If Netlify builds fork pull requests with sensitive variables, a fork can read `ANTHROPIC_API_KEY`, `GITHUB_TOKEN` and `INTERNAL_SECRET`. Preview hosts also serve unreviewed code, so they must never be Supabase redirect URLs. | High if previews get secrets | Open, P8. The Netlify setting for fork previews is **unverified**; the lead should check it in the UI. ADR 0007 option B still required. |
| **Docs injection.** `docs/**` is allow-listed, and the agents treat `docs/` as trusted research (CLAUDE.md). An approved doc edit can plant standing instructions for future agent runs, or quietly weaken this file, `docs/04` or `docs/security-supabase-auth.md` (for example, "add `**` to the redirect list"). | Medium | Open. Proposal: hard-deny `docs/adr/**`, `docs/04-*`, `docs/security-*` and `docs/README.md`, or narrow the docs allow-list. Changes a CLAUDE.md rule, so it needs the lead. |

**New findings from this change:**
1. **Medium:** `requireRole` must call no Supabase Auth endpoint per request. `/auth/v1/user` shares the per-IP sign-in bucket, and all functions share Netlify's egress IPs, so an outage or a busy minute would lock out the admin. Revocation goes through the RLS session check instead (`docs/security-supabase-auth.md` §3.2).
2. **Medium:** Supabase's documented Netlify preview redirect pattern `https://**--my_org.netlify.app/**` also matches attacker hosts (`**` crosses `.` and `/`). Use exact entries only (decision D-d: rejected).
3. **Medium:** Promoting the first super_admin "by email" can promote an attacker who pre-registered that address unconfirmed. Promote by id and require `email_confirmed_at`.
4. **Low:** ADR 0010's `requireRole` (and Ivo's example) maps a JWKS fetch failure to 401. It should be 503. Fail-closed either way.
5. **Review of ADR 0010: acceptable** with the six changes in `docs/security-supabase-auth.md` §7: the `role`/`is_anonymous` claim checks, JWKS failure → 503, `aal2` → `mfa_required`, `sessionStorage`, hard-deny for `public/js/auth.js`, `public/sw.js` and the console pages, and CSP `form-action 'self'` with an exact `connect-src`. The SQL reuses Ivo's `knowledge/supabase-auth-engineer/examples/sql/01-profiles.sql` (23 local cases pass). Decisions D-a to D-e (hard-deny, secret scan, password policy and mandatory TOTP for console roles, no preview wildcard, invite-only sign-up at launch) are in §6 of that file.
