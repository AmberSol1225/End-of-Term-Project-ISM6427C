# Sessions, token lifetimes and where the browser keeps them

Sources (read 2026-12-14; supabase.com is blocked, so read from the docs source on GitHub):
- https://supabase.com/docs/guides/auth/sessions , `supabase/supabase` `master:apps/docs/content/guides/auth/sessions.mdx`
- https://supabase.com/docs/guides/auth/signout , `master:apps/docs/content/guides/auth/signout.mdx`
- supabase-js source (`supabase/supabase-js` `master`): `packages/core/auth-js/src/GoTrueClient.ts` (default options, storage selection) and `packages/core/supabase-js/src/SupabaseClient.ts`
- Our own threat: `docs/security-review-2026-12-14.md` (Vera) and ADR 0009 (Teo).

## Facts
- A session = access token (JWT) + refresh token. "By default, it lasts indefinitely and a user can have an unlimited number of active sessions on as many devices." "Access tokens are designed to be short lived, usually between 5 minutes and 1 hour while refresh tokens never expire but can only be used once."
- Default access-token lifetime: "Most applications should use the default expiration time of 1 hour"; "Values below 5 minutes, and especially below 2 minutes, should not be used in most situations" (clock skew, refresh load).
- supabase-js defaults (auth-js `DEFAULT_OPTIONS`): `autoRefreshToken: true`, `persistSession: true`, `detectSessionInUrl: true`, `flowType: 'implicit'`, `storageKey: 'sb-<ref>-auth-token'` style key. With `persistSession` the storage is `globalThis.localStorage` when available, otherwise in-memory.
- Refresh-token reuse detection: a reuse outside the default 10 s interval terminates the whole session. "It does not guard against the case where a user's session is stolen from their device."
- Time-boxed sessions, inactivity timeout and single-session-per-user are "only available on Pro Plans and up". On Free the session lasts until sign-out.
- HTTP-only cookies: "This is possible, but only for apps that use the traditional server-only web app approach ... If your app uses any client side JavaScript to build a rich user experience, using HTTP-Only cookies is not feasible since only your server will be able to read and refresh the session". the Supabase JavaScript libraries "provide only limited support". Our PWA is client-side JS, so the session is in script-readable storage.
- `signOut()` default `scope: 'global'` signs out every device; `{ scope: 'local' }` only this one. Neither revokes the current access token before `exp` (doc 02).

## What this means for us (analysis, not Supabase text)
1. **XSS = account takeover.** Any script running on our origin can read the session from localStorage (access token and long-lived refresh token) and call `/api/*` as the human. This is the same hole as Vera's High finding in `docs/security-review-2026-12-14.md`: the Agent Console lets agents propose `public/**` changes that deploy to the same origin on Approve (D2), so agent-written JavaScript is same-origin JavaScript and could act with the signed-in admin's token, including calling Approve. A stolen **refresh** token outlives the 1 h access token.
2. Controls that apply (for Vera to rule on; none is a Supabase feature except where noted):
   - Strict CSP: `script-src 'self'`, no inline script, no third-party script, `object-src 'none'`, `base-uri 'self'`; supabase-js is vendored same-origin (ADR 0010). `connect-src` lists only `'self'` and the exact Supabase origin.
   - Human review of every `public/**/*.js` proposal diff before Approve is the real gate. Consider requiring a second, explicit confirmation for proposals that add or change JavaScript.
   - Step-up for Approve: require a recent sign-in (`iat`/`amr` timestamp in the verified claims) or `aal2` (TOTP MFA; claim `aal` is in the token, jwt-fields page) before `proposal-approve`. This blunts a stolen long-lived session but does **not** stop script running inside an already authenticated page. MFA availability and limits on the Free plan were not read (unverified; the rate-limits table lists MFA endpoints).
   - Keep the Console on its own origin (separate Netlify site) so public-site JS cannot read its storage. A bigger change; a decision for the lead and Teo.
   - Never log tokens, never put them in URLs, never store them anywhere except supabase-js's own storage. After a suspected XSS, `signOut({ scope: 'global' })` revokes refresh tokens; access tokens still live until `exp`; demote the role to cut off at once.
3. **Roles are read on every request**, so demoting a stolen account takes effect on its next call even though the token stays valid.

## Unverified
- Whether an access token's session is checked by `/auth/v1/user` after sign-out.
- Whether MFA (TOTP) can be enabled on the Free plan for this project, and the effect on our flows.
