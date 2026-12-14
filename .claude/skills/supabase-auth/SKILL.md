---
name: supabase-auth
description: How this app signs people in with Supabase Auth, covering email and password (sign up, log in, log out, forgot password), Continue with Google (PKCE), the publishable key only (never a secret or service_role key), redirect URLs for Netlify, SMTP and rate limits, and what the browser session means for XSS. Use when building, wiring, reviewing or testing any sign-in page, auth callback, Supabase env var or Supabase Dashboard setting.
---

# Supabase Auth (client side and setup)

Decision D5, ADR 0009 and ADR 0010. Knowledge notes with sources: `knowledge/supabase-auth-engineer/docs/` (read them; they say what was verified and what is not). The server side (profiles table, roles, the check every function runs) is `supabase-rls-and-roles`. `console-auth` is superseded.

## Keys and values (docs 01)
- The project has **only** `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_...`). Both are public by design and are served by `GET /api/config` as `{supabaseUrl, publishableKey}`.
- **Never** a secret key (`sb_secret_...`) or the legacy `service_role` / `anon` JWT keys: not in Netlify, code, docs, tests, fixtures, logs or the browser. A secret key bypasses Row Level Security. Supabase says it is deprecating the legacy pair in early 2027.
- The Google OAuth client secret is pasted into the Supabase Dashboard only.

## Browser client (docs 05, 06)
supabase-js runs **in the browser only** (ADR 0010). Functions use `jose` and plain `fetch`, never supabase-js. The UMD bundle is copied at build to `public/vendor/supabase.js` (same origin, so `script-src 'self'` holds). Then:
```js
const { supabaseUrl, publishableKey } = await (await fetch("/api/config")).json();
const supabase = window.supabase.createClient(supabaseUrl, publishableKey, {
  auth: { flowType: "pkce", detectSessionInUrl: true, autoRefreshToken: true, persistSession: true },
});
supabase.auth.onAuthStateChange((event, session) => { /* register right after createClient */ });
```
- **Set `flowType: "pkce"` explicitly.** supabase-js defaults to the implicit flow (tokens in the URL fragment).
- Register `onAuthStateChange` immediately after creating the client; OAuth and recovery redirects reload the page.
- Never read or write the session in localStorage yourself, never log a token, never put one in a URL. The only caller of the token is `authFetch` (`frontend-implementation`).
- The browser never queries Supabase tables. Role and email come from `GET /api/me`.

## Flows
| Flow | Call | Rules |
|---|---|---|
| Sign up | `auth.signUp({ email, password, options: { emailRedirectTo: origin + "/auth/callback" } })` | Keep **Confirm email** on. Show "Check your email" whatever the result: an existing address returns a fake user or `User already registered`, so never reveal whether an address is registered. |
| Log in | `auth.signInWithPassword({ email, password })` | One generic message for any failure ("Email or password is wrong, or the email isn't confirmed"). |
| Google | `auth.signInWithOAuth({ provider: "google", options: { redirectTo: origin + "/auth/callback" } })` | No extra scopes, no `access_type: "offline"`, never store `provider_token`. Full-page redirect; no Google script (CSP). |
| Callback page `/auth/callback` | supabase-js exchanges `?code=` (`detectSessionInUrl`); then `history.replaceState` to drop the query; go to Home, or the console if `/api/me` says the role may | Handle `error` / `error_description` in the URL with a fixed message, never as HTML. |
| Log out | `auth.signOut({ scope: "local" })` | Default scope is `global` (every device). Sign-out does **not** revoke the access token before `exp`; roles are checked per request, so demotion is the instant cut-off. |
| Forgot password | page A: `auth.resetPasswordForEmail(email, { redirectTo: origin + "/reset-password" })` | Same neutral message whether or not the account exists. One request per user per 60 s. |
| Set new password | page B `/reset-password`: on `PASSWORD_RECOVERY` show a new-password form, then `auth.updateUser({ password })` | Open the link in the same browser that asked (PKCE verifier). Then sign out other sessions or ask to sign in again. |
Password rules are Dashboard settings (min length at least 8; leaked-password check is Pro-only, so not on Free).

## Supabase Dashboard setup (the lead does this; tell them exactly)
1. Auth > Providers > Email: Confirm email **on**. Google: paste Client ID and Secret.
2. Auth > URL Configuration: **Site URL** = the production URL (not localhost). **Redirect URLs** = exact `https://<site>/auth/callback` and `https://<site>/reset-password`, plus `http://localhost:8888/**` for local dev, plus a deploy-preview pattern only if previews must sign in (Supabase's Netlify example is `https://**--my_org.netlify.app/**`; ours would be like `https://deploy-preview-*--<site>.netlify.app/**`, unverified). No `https://**`.
3. Google Cloud: OAuth client type Web; Authorized JavaScript origins = the site origin (scheme and host only); Authorized redirect URI = the Supabase callback `https://<project-ref>.supabase.co/auth/v1/callback` copied from the Dashboard's Google provider page. Scopes: `openid`, email, profile only. (Google's own pages were not fetched: unverified against Google.)
4. JWT Signing Keys: switch to an **asymmetric** key (ES256 or RS256). Functions reject HS256 tokens, so with the legacy secret every console request returns 401.
5. **Custom SMTP** before real sign-ups. The built-in sender delivers only to project team members, 2 emails an hour, no SLA. Custom SMTP works on the Free plan.
6. Rate limits to expect: 30 sign-in/sign-up requests per 5 minutes per IP; reset and confirmation emails 1 per 60 s per user; 429 `over_request_rate_limit` / `over_email_send_rate_limit`. Show "Too many tries, wait a minute".
7. Free projects can be paused after 1 week of inactivity; sign-in and the console then fail closed (public recipes still work).

## Sessions and XSS (docs 06)
supabase-js keeps the session, including the long-lived refresh token, in localStorage. Any script on our origin can use it. Agent proposals can add same-origin JavaScript (D2), which is Vera's High finding, so: keep `script-src 'self'`, no inline script, no third-party script; `connect-src` has the exact Supabase origin and nothing else; the human reads every `public/**/*.js` diff before Approve; security-expert rules on step-up for Approve (recent sign-in or MFA `aal2`). Details and options: `knowledge/supabase-auth-engineer/docs/06-sessions-and-browser-storage.md`.

## UX and accessibility (with Wren)
Labelled email and password fields with `autocomplete` (`email`, `current-password`, `new-password`), paste allowed, errors linked by `aria-describedby` and announced, visible focus, no CAPTCHA unless needed, the Google button is a real `button` with text (do not use Google's script or logo assets without checking their brand rules: unverified). Show a plain "no access" page for a signed-in `user` role.

## Tests (mock Supabase)
No real Supabase in tests. Playwright stubs `/api/config`, `/api/me` and the supabase-js calls; Vitest signs tokens with a throw-away key (see `knowledge/supabase-auth-engineer/examples/`). Must-pass: a token for another project, an expired token, `alg: none`, HS256 and a `user` role are all refused; no `sb_secret_` or `service_role` string anywhere in the repo or built output.
