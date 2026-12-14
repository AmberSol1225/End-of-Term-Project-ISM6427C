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

Our choice for the project: ADR 0010 uses `getClaims` plus our own `iss`/`aud`/`sub` checks. The worked example `examples/01-verify-access-token.mjs` shows the same checks with jose, and `lib/claims.mjs` is the shared post-verification check. Either is acceptable if the post-verification checks are present. The lead must confirm the project uses an **asymmetric signing key** (Dashboard JWT signing keys page), or `getClaims` becomes a network call (unverified which setting the project has).

## Caching and revocation (signing keys page)
- JWKS is "cached by Supabase's edge servers for 10 minutes", and supabase-js "may cache the keys in memory for an additional 10 minutes"; "this multi-level cache is cleared every 20 minutes". "Make sure that you do not cache this data for longer in your application."
- After an urgent signing-key revocation your app "may still trust and authenticate JWTs signed with the revoked key" until its caches clear; "Supabase products ... do not rely on this cache". So **a call that reaches PostgREST with the same token (our `profiles` lookup) is a second, uncached validation** of that token. Wait at least 20 minutes after creating a standby key or revoking one.
- If outbound HTTPS to the JWKS URL is blocked, the public keys can be copied into the app (signing-keys page). Not needed on Netlify.
- HS256 "Not recommended for production applications." Verifying with the shared secret is "strongly" discouraged.

## Sign-out does not revoke an access token
`signOut()`: "This does not revoke the JWT and it will still be valid until it expires" (supabase-js source). Signout guide: "Access Tokens of revoked sessions remain valid until their expiry time, encoded in the `exp` claim." Default expiry 1 hour; the sessions guide advises against values under 5 minutes. The sessions guide says you can check that the `session_id` claim "corresponds to a row in the `auth.sessions` table" but that table is not reachable with a publishable key. Practical consequences for us: (a) to cut someone off at once, change their `role` in `profiles`, which the next request sees; (b) for the Approve call, optionally also call `getUser(token)` so the Auth server vouches for the token. Whether `/auth/v1/user` rejects an access token whose session was signed out is **unverified** (not stated in the pages read).

## Server-side client settings (supabase-js)
On a server, create the client with `persistSession: false`, `autoRefreshToken: false`, `detectSessionInUrl: false` (these are the documented client options; the defaults are `true`). Per the creating-a-client page, "Never trust `supabase.auth.getSession()` inside server code ... It reads the session out of the cookie without revalidating it."
To query tables **as the user** with the publishable key, the JWTs guide says to pass the user's JWT with the `accessToken` option:
```ts
createClient(SUPABASE_URL, PUBLISHABLE_KEY, { accessToken: async () => userJwt, auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
```
and notes: "In the past there was a recommendation to set custom headers on the Supabase client with the `Authorization` header including your custom JWT. This is no longer recommended as it's less flexible and causes confusion when combined with a user session from Supabase Auth." In `SupabaseClient.ts`, a client built with `accessToken` makes every `supabase.auth.*` access throw an error ending "is not possible", so use a separate client for `getClaims`/`getUser`. (ADR 0010 currently says `global.headers.Authorization`; the source still supports it via a `hasCustomAuthorizationHeader` flag, but the docs now recommend `accessToken`. Flagged for the architect.)

## Unverified
- Whether the project's tokens are ES256/RS256 or HS256 (project setting).
- Behaviour of `/auth/v1/user` for a signed-out session's token.
- `supabase-js` version-specific behaviour: sources were read from the `master` branch on 2026-12-14, which may be newer than the version we pin.
