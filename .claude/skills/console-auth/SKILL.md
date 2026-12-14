---
name: console-auth
description: SUPERSEDED by supabase-auth and supabase-rls-and-roles (ADR 0009, decision D5); read those instead. The old Agent Console password gate (scrypt hash in an env var, signed __Host- session cookie in Blobs, CSRF/Origin checks, login lockout), required because the project is on the Netlify Free plan. Use when building or testing login, logout, session checks or any protected console endpoint or page.
---

# Console auth

> **SUPERSEDED (2026-12-14, ADR 0009, decision D5).** The console no longer has its own password, `__Host-` cookie, `sessions` Blobs store or login lockout. Sign-in is Supabase Auth, and every console function runs `requireRole(req, CONSOLE_ROLES)`. Use **`supabase-auth`** (client flows, keys, Google, reset, redirect URLs) and **`supabase-rls-and-roles`** (profiles table, RLS, the server-side gate). Do not build anything below; it stays as history and for what still carries over:
> - **Carries over:** on every POST require `Content-Type: application/json` and a same-origin `Origin` (defence in depth, even though a Bearer header is not sent automatically by the browser); generic error text that never says which part of a sign-in failed; rate limits on expensive routes; fail closed.
> - **Replaced:** `CONSOLE_PASSWORD_HASH`, `SESSION_SECRET`, `POST /api/login`, `POST /api/logout`, `requireSession`, the cookie and the `sessions` store.


**Decision D3: Netlify Free plan.** Built-in password protection is not available (Pro only) and would lock the public app anyway, so the console has its own gate. Background: `docs/04-agent-console-and-security.md` §4.7.

## Login: `POST /api/login` `{ password }`
1. Rate limit: `config.rateLimit` 5/60 s per IP, plus a Blobs counter `login:{ip}:{hour}`; after 10 failures in an hour → 429 for 15 min.
2. Verify with Node `crypto.scrypt` against `CONSOLE_PASSWORD_HASH` (format `scrypt$N$r$p$salt$hash`, base64), using `crypto.timingSafeEqual`.
3. On success: `sessionId = randomUUID()`; store `sessions/{id}` = `{createdAt, expiresAt: +8h}`; set the cookie
   `__Host-console=<id>.<base64url(HMAC-SHA256(SESSION_SECRET, id))>; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=28800`.
4. Response is the same generic error for every failure ("Wrong password"). Never say which part failed.

## Every protected function (`/api/agents/*`, `/api/jobs/*`, `/api/proposals/*`, `/api/logout`)
- Parse the cookie → check the HMAC (timing-safe) → load the session with a strong read → check the expiry. If any step fails: **401, fail closed**.
- POST/PUT/DELETE: require `Origin` == `process.env.URL` (or the deploy URL) and `content-type: application/json`; otherwise 403.
- One helper, `requireSession(req, context)`, in `netlify/lib/auth.ts`; used by all of them; unit-tested.

## Logout
Delete the Blobs session and clear the cookie (`Max-Age=0`).

## Make the hash (lead runs this locally; never commit the output)
`node -e "const c=require('crypto');const s=c.randomBytes(16);const h=c.scryptSync(process.argv[1],s,64,{N:16384,r:8,p:1});console.log(['scrypt',16384,8,1,s.toString('base64'),h.toString('base64')].join('$'))" 'your-password'`

## UX (with Wren)
A labelled password field; paste and password managers allowed (WCAG 2.2 SC 3.3.8); the error is linked via `aria-describedby`; no CAPTCHA.
