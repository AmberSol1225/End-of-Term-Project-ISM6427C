# Verifying a Supabase access token inside a Netlify Function

Sources (read 2026-12-14; supabase.com is blocked, so read from the docs source on GitHub):
- https://supabase.com/docs/guides/auth/jwts , `supabase/supabase` `master:apps/docs/content/guides/auth/jwts.mdx`
- https://supabase.com/docs/guides/auth/jwt-fields , `master:apps/docs/content/guides/auth/jwt-fields.mdx`
- https://supabase.com/docs/guides/auth/signing-keys , `master:apps/docs/content/guides/auth/signing-keys.mdx`
- https://supabase.com/docs/guides/auth/server-side/creating-a-client , `master:apps/docs/content/guides/auth/server-side/creating-a-client.mdx`
- supabase-js reference text, in the source comments of `supabase/supabase-js` `master:packages/core/auth-js/src/GoTrueClient.ts` (`getClaims`, `getUser`, `getSession`, `signOut`) and `packages/core/supabase-js/src/SupabaseClient.ts`
- jose docs: https://github.com/panva/jose , read as `panva/jose` `main:docs/jwt/verify/functions/jwtVerify.md`, `docs/jwt/verify/interfaces/JWTVerifyOptions.md`, `docs/jwks/remote/functions/createRemoteJWKSet.md`, `docs/jwks/remote/interfaces/RemoteJWKSetOptions.md`
- Sign-out: https://supabase.com/docs/guides/auth/signout , `master:apps/docs/content/guides/auth/signout.mdx`

## The token
Access token = JWT `<header>.<payload>.<signature>`. Header has `alg` (HS256, ES256 or RS256) and `kid`. Claims that matter (jwt-fields page): `iss` (`https://<ref>.supabase.co/auth/v1`), `aud` (`authenticated` for signed-in users, `anon` for anonymous-key tokens), `exp`, `iat`, `sub` (user UUID), `role` (`authenticated`), `aal`, `session_id`, `email`, `is_anonymous`, and `app_metadata` / `user_metadata`. Required claims "cannot be removed".
`iss`: "If you append `/.well-known/jwks.json` to this URL you'll get access to the public keys with which you can verify the token."

## Three ways to verify (all use only the project URL and, for two of them, the publishable key)
1. **`supabase.auth.getClaims(token)`**. The JWTs guide says to "rely on `supabase.auth.getClaims()`, or other high-quality JWT verification libraries". From the supabase-js source comments: with asymmetric signing keys it verifies the signature locally with WebCrypto against the cached JWKS; with a symmetric (HS256) project, or if WebCrypto is missing, it "always sends a request similar to `getUser()`". It rejects an expired token. **Reading the code, it does not compare `iss`, `aud`, `role` or `is_anonymous`** (it checks `exp` and the signature), so our code must check those afterwards. It also does not look at `nbf`.
2. **`supabase.auth.getUser(token)`**. "performs a network request to the Supabase Auth server, so the returned value is authentic and can be used to base authorization rules on"; "Should always be used when checking for user authorization on the server." Use it when the project still has an HS256 secret (the Supabase JWTs guide: "we recommend always verifying a user access token directly with the Auth server" via `GET /auth/v1/user` with `apikey: <publishable key>` and `Authorization: Bearer <JWT>`). It costs a round trip; the guide warns it "can be slow" from far-away or edge servers.
3. **jose** against the public JWKS (the guide's own example):
   ```ts
   import { createRemoteJWKSet, jwtVerify } from 'jose'
   const PROJECT_JWKS = createRemoteJWKSet(new URL('https://project-id.supabase.co/auth/v1/.well-known/jwks.json'))
   async function verifyProjectJWT(jwt: string) { return jwtVerify(jwt, PROJECT_JWKS) }
   ```
   jose options we add (all in the jose docs): `algorithms` (accepted `alg` values; "Unsecured JWTs (`alg: "none"`) are never accepted"), `issuer`, `audience` ("Requires the claim to be present"), `requiredClaims`, `clockTolerance`. `createRemoteJWKSet` caches keys for 10 minutes by default (`cacheMaxAge` 600000 ms), refetches an unknown `kid` at most once per `cooldownDuration` (30 s default), times out after 5 s by default, and "Exactly one key must match".
   - The JWKS endpoint "does not return any keys if you are not using asymmetric JWT signing keys." With an HS256 project, jose-with-JWKS cannot work; use `getUser`.

**Our choice (ADR 0010, aligned 2026-12-14): option 3, jose, in functions; supabase-js is browser-only.** Reason: `getClaims()` "always sends a request similar to `getUser()`" on an HS256 project, so on the wrong setting it would quietly turn every check into an Auth-server call instead of failing. The functions therefore accept only `ES256` and `RS256`, require `iss` = `${SUPABASE_URL}/auth/v1`, `aud` = `authenticated`, `exp` and a UUID `sub`, and cache the JWKS at most 10 minutes. `examples/lib/verify-token.mjs` does this and `examples/01-verify-access-token.mjs` proves 21 attack and edge cases; `lib/claims.mjs` holds the post-verification claim checks. The lead must switch the project to an **asymmetric signing key** (Dashboard JWT signing keys page) or every console request returns 401 (unverified which setting the project has now).

## Caching and revocation (signing keys page)
- JWKS is "cached by Supabase's edge servers for 10 minutes", and supabase-js "may cache the keys in memory for an additional 10 minutes"; "this multi-level cache is cleared every 20 minutes". "Make sure that you do not cache this data for longer in your application."
- After an urgent signing-key revocation your app "may still trust and authenticate JWTs signed with the revoked key" until its caches clear; "Supabase products ... do not rely on this cache". So **a call that reaches PostgREST with the same token (our `profiles` lookup) is a second, uncached validation** of that token. Wait at least 20 minutes after creating a standby key or revoking one.
- If outbound HTTPS to the JWKS URL is blocked, the public keys can be copied into the app (signing-keys page). Not needed on Netlify.
- HS256 "Not recommended for production applications." Verifying with the shared secret is "strongly" discouraged.

## Sign-out does not revoke an access token
`signOut()`: "This does not revoke the JWT and it will still be valid until it expires" (supabase-js source). Signout guide: "Access Tokens of revoked sessions remain valid until their expiry time, encoded in the `exp` claim." Default expiry 1 hour; the sessions guide advises against values under 5 minutes. The sessions guide says you can check that the `session_id` claim "corresponds to a row in the `auth.sessions` table" but that table is not reachable with a publishable key. Practical consequences for us: (a) to cut someone off at once, change their `role` in `profiles`, which the next request sees; (b) for the Approve call, optionally also call `getUser(token)` so the Auth server vouches for the token. Whether `/auth/v1/user` rejects an access token whose session was signed out is **unverified** (not stated in the pages read).

## Reading the role as the user, without supabase-js (ADR 0010)
After the token is verified, the function calls PostgREST with plain `fetch`: `GET ${SUPABASE_URL}/rest/v1/profiles?select=id,role&id=eq.<sub>` with `apikey: <publishable key>` and `Authorization: Bearer <user token>`, 5-second timeout. The `apikey` header carries the publishable key (API keys page: "Send publishable and secret keys on the `apikey` header"), and the Bearer carries the user's JWT, which PostgREST validates itself and maps to the `authenticated` role (JWTs guide: "Your Supabase project accepts a JWT in the `Authorization: Bearer <jwt>` header"; the cURL example there sends both headers). RLS then returns at most the caller's own row. `examples/lib/profile-fetch.mjs` and `examples/02-role-gate.mjs` implement and test this against a fake PostgREST.
Why not a supabase-js client on the server: the JWTs guide now says custom `Authorization` headers on the client are "no longer recommended", and the `accessToken` option disables `supabase.auth.*` (`SupabaseClient.ts` throws an error ending "is not possible"); plain `fetch` has neither problem and adds no dependency. If a supabase-js client is ever used server-side, use `persistSession: false`, `autoRefreshToken: false`, `detectSessionInUrl: false`, and never `getSession()` ("Never trust `supabase.auth.getSession()` inside server code").

## Unverified
- Whether the project's tokens are ES256/RS256 or HS256 (project setting).
- Behaviour of `/auth/v1/user` for a signed-out session's token.
- `supabase-js` version-specific behaviour: sources were read from the `master` branch on 2026-12-14, which may be newer than the version we pin.
