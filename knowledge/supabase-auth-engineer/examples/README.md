# Examples: Supabase Auth (Mira)

Three small examples. Each was run on 2026-12-14 and the output below is what it printed. They use **no real keys**: tokens are signed by throw-away local keys, the "Supabase" is a local fake (`lib/fake-supabase.mjs`, publishable key `sb_publishable_FAKE_for_tests_only`), and the SQL runs on a throw-away local Postgres. No secret key or `service_role` key is used anywhere, and nothing here talks to supabase.com.

| File | Shows | Pattern from |
|---|---|---|
| `01-verify-access-token.mjs` | `jose` checks an access token: algorithm allow-list (ES256, RS256), issuer, audience, expiry, JWKS cache | `../docs/02-verifying-tokens-on-the-server.md` |
| `02-role-gate.mjs` | `requireRole(req, CONSOLE_ROLES)`: token, then `profiles.role` read with a plain `fetch` and the user's own token, fixed 401/403/503 codes (incl. `aal2` step-up → 403 `mfa_required`, JWKS outage → 503 `auth_unavailable`), fail closed | `../docs/02`, `../docs/03` |
| `03-profiles-rls.mjs` | The real `sql/01-profiles.sql` on Postgres: own row only, nobody can change their role, trigger ignores metadata | `../docs/03-profiles-rls-and-roles.md` |

Libraries in `lib/` mirror what `netlify/lib/auth.ts` and `netlify/lib/roles.ts` should do (`claims.mjs`, `verify-token.mjs`, `role-gate.mjs`, `profile-fetch.mjs`). `sql/00-auth-stub.sql` is a local stand-in for the parts of Supabase the SQL needs (roles, `auth.users`, `auth.uid()`). `sql/01-profiles.sql` is the SQL for production.

## Run
```bash
cd knowledge/supabase-auth-engineer/examples
npm ci            # installs jose 6.3.1 into ./node_modules here (gitignored); nothing is added to the repo root
node 01-verify-access-token.mjs
node 02-role-gate.mjs
node 03-profiles-rls.mjs   # needs Postgres server binaries (initdb, pg_ctl); exits 77 (SKIPPED) if absent
```
`knowledge/run-all-examples.sh` does all of this, runs `npm ci` itself if `jose` is missing, and reports exit code 77 as skipped, not passed. When run as root, example 03 starts Postgres as the `postgres` user with `runuser`.

## Verified output (2026-12-14)

### 01-verify-access-token
```
pass  valid ES256 token -> accepted
pass  payload edited, signature kept -> rejected (ERR_JWS_SIGNATURE_VERIFICATION_FAILED)
pass  signature bytes flipped -> rejected (ERR_JWS_SIGNATURE_VERIFICATION_FAILED)
pass  alg none (unsecured JWT) -> rejected (ERR_JOSE_ALG_NOT_ALLOWED)
pass  HS256 forged with the public key as secret (algorithm confusion) -> rejected (ERR_JOSE_ALG_NOT_ALLOWED)
pass  legacy-style service_role token, HS256, no aud -> rejected (ERR_JOSE_ALG_NOT_ALLOWED)
pass  expired 2 minutes ago -> rejected (ERR_JWT_EXPIRED)
pass  expired 2 seconds ago (inside the 5 s skew) -> accepted
pass  no exp claim -> rejected (ERR_JWT_CLAIM_VALIDATION_FAILED)
pass  not valid yet (nbf in the future) -> rejected (ERR_JWT_CLAIM_VALIDATION_FAILED)
pass  wrong audience (anon) -> rejected (ERR_JWT_CLAIM_VALIDATION_FAILED)
pass  wrong issuer (another project) -> rejected (ERR_JWT_CLAIM_VALIDATION_FAILED)
pass  role claim is not authenticated -> rejected (not an authenticated-role token)
pass  anonymous sign-in user -> rejected (anonymous user)
pass  subject is not a UUID -> rejected (bad subject)
pass  signed by an attacker key with our kid -> rejected (ERR_JWS_SIGNATURE_VERIFICATION_FAILED)
pass  signed by an attacker key with an unknown kid -> rejected (ERR_JWKS_NO_MATCHING_KEY)
pass  empty string -> rejected (malformed)
pass  not a JWT -> rejected (malformed)
pass  20 KB of junk -> rejected (malformed)
pass  token from a newly rotated-in key (JWKS refetched) -> accepted
default verifier: 10 tokens (5 good, 5 with junk kids) caused 1 JWKS fetch(es)
OK 01-verify-access-token (21 cases)
```

### 02-role-gate
```
pass  no Authorization header -> 401 auth_required
pass  Basic scheme -> 401 auth_required
pass  Bearer with a short junk token -> 401 auth_required
pass  Bearer with a well-shaped but unsigned token -> 401 auth_invalid
pass  super_admin with a valid token -> 200
pass  admin with a valid token -> 200
pass  plain user -> 403 forbidden_role
pass  signed in, but no profile row -> 403 no_profile
pass  expired token for a super_admin -> 401 auth_invalid
pass  token for another project -> 401 auth_invalid
pass  admin with aal1 (no TOTP yet) -> 403 mfa_required
pass  super_admin with aal1 -> 403 mfa_required
pass  super_admin, aal claim missing -> 403 mfa_required
pass  super_admin with aal2 -> 200
pass  admin with aal2 -> 200
pass  plain user with aal1: the role check comes first -> 403 forbidden_role
pass  no profile with aal1: no_profile comes first -> 403 no_profile
pass  user_metadata.role = super_admin, profile says user -> 403 forbidden_role
pass  app_metadata.role = super_admin, profile says user -> 403 forbidden_role
pass  top-level role claim = super_admin -> 401 auth_invalid
pass  profiles lookup sends apikey = publishable key and Authorization = the user's token
pass  Supabase REST answers HTTP 500 -> 503 auth_unavailable
pass  Supabase REST answers HTTP 401 -> 503 auth_unavailable
pass  Supabase REST unreachable -> 503 auth_unavailable
pass  the lookup refuses to be built with a secret key
pass  JWKS endpoint answers HTTP 500 (cold cache) -> 503 auth_unavailable
pass  JWKS endpoint unreachable -> 503 auth_unavailable
pass  JWKS back up: same token verifies again -> 200
pass  profile lookup throws -> 503 auth_unavailable
pass  profile lookup hangs past the timeout -> 503 auth_unavailable
pass  RLS broken: lookup returns someone else's row -> 403 profile_mismatch
pass  role value outside the known set -> 403 forbidden_role
pass  role is null -> 403 forbidden_role
pass  admin when only super_admin is allowed -> 403 forbidden_role
pass  same token after the lead demotes the user -> 403 forbidden_role
OK 02-role-gate (35 cases + pure decideRole checks)
```

### 03-profiles-rls (Postgres 16.15)
```
pass  trigger: one profile per new user, all role 'user' -> 3 user
pass  trigger ignores role claims in user/app metadata (user C) -> user
pass  A reads profiles -> only A's row -> aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa user
pass  A asks for B's row by id -> nothing -> 0
pass  authenticated with no sub claim -> nothing -> 0
pass  anon (signed out) cannot read -> true
pass  A: UPDATE own role to super_admin -> true
pass  A: UPDATE someone else's role -> true
pass  A: INSERT a super_admin row -> true
pass  A: DELETE own row -> true
pass  anon: UPDATE -> true
pass  service_role (secret key) has no access either -> true
pass  A cannot call the trigger function over RPC -> true
pass  owner sets A to super_admin in the SQL editor -> true
pass  A now reads their new role -> super_admin
pass  B still reads 'user' -> user
pass  CHECK constraint: owner cannot set role 'owner' -> true
pass  demotion is one UPDATE -> true
pass  mistaken grant+policy: authenticated UPDATE role is still rejected by the trigger -> true
pass  mistaken grant+policy: authenticated UPDATE id is rejected -> true
pass  mistaken grant+policy: authenticated INSERT as super_admin is rejected -> true
pass  mistaken grant+policy: service_role (BYPASSRLS) UPDATE is rejected -> true
pass  deleting auth user C cascades to the profile -> 0
OK 03-profiles-rls (23 cases, Postgres 16.15)
```

## Mutation checks (do the tests catch real mistakes?)
Example 03 was run against deliberately broken copies of `sql/01-profiles.sql`; each must fail, and the original was restored and compared byte for byte.

| Broken on purpose | Result |
|---|---|
| `profiles_guard` trigger removed | 4 cases FAIL |
| `handle_new_user` reads the role from user metadata | 2 cases FAIL |
| policy changed to `using (true)` | 5 cases FAIL |
| `revoke all` removed (default grants kept) | 7 cases FAIL |

## What these do not prove (unverified)
- The SQL ran on plain Postgres with a stub `auth` schema, not on a hosted Supabase project. Hosted-only details (the SQL editor runs as `postgres`; `revoke execute ... from service_role` on a real project; whether `auth.users` triggers fire for Google sign-ups) must be checked on the real project once the lead creates it.
- The project's JWT signing key must be an asymmetric key (ES256 or RS256), or `jose` will reject every token (fail closed). Check in the Dashboard.
- Network behaviour of the real `.well-known/jwks.json` and `/rest/v1/profiles` endpoints is taken from the docs in `../docs/`, not from a live call (supabase.com is not reachable from this environment).
