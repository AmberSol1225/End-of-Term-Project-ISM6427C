# Supabase API keys: publishable, secret, and the legacy pair

Sources (read 2026-12-14). supabase.com is blocked by this session's proxy, so each page was read from the official docs source on GitHub:
- https://supabase.com/docs/guides/getting-started/api-keys , read as `supabase/supabase` `master:apps/docs/content/guides/getting-started/api-keys.mdx` via raw.githubusercontent.com
- the deprecation banner partial, `master:apps/docs/content/_partials/api_keys_deprecation.mdx`
- https://supabase.com/docs/guides/getting-started/migrating-to-new-api-keys , read as `master:apps/docs/content/guides/getting-started/migrating-to-new-api-keys.mdx` (only skimmed; the key facts below come from the first page)
- https://supabase.com/docs/guides/api/securing-your-api , read as `master:apps/docs/content/guides/api/securing-your-api.mdx`
- https://supabase.com/docs/guides/database/postgres/row-level-security , read as `master:apps/docs/content/guides/database/postgres/row-level-security.mdx`

## The four key types
| Type | Looks like | Privilege | Where it may be used |
|---|---|---|---|
| Publishable | `sb_publishable_...` | Low | "Safe to expose online: web page, mobile or desktop app, GitHub actions, CLIs, source code." |
| Secret | `sb_secret_...` | Elevated | "Only use in backend components of your app". It bypasses Row Level Security. |
| `anon` (legacy) | long-lived JWT starting `eyJ` | Low | "Legacy version of publishable keys." |
| `service_role` (legacy) | long-lived JWT | Elevated | "Legacy version of secret keys." |

- "Publishable and secret keys are short strings, not JWTs. If a tool, tutorial, or AI assistant tells you to copy a long key that begins with `eyJ`, it was written for the legacy keys."
- Deprecation banner on the page: "Supabase is deprecating the `anon` and `service_role` keys in early 2027." Creating the new keys "doesn't revoke your legacy keys. Both key systems work at the same time"; legacy keys stay valid until disabled in **Settings > API Keys** (Dashboard).
- Send them on the `apikey` header. Because they are not JWTs, "anything that tries to verify one as a JWT fails". A secret key "doesn't work in a browser" (Supabase matches `User-Agent` and returns 401).

## What the key does and does not decide
"An API key doesn't distinguish between users but between applications." Supabase Auth says who the user is. A key maps to a Postgres role: publishable + no signed-in user = `anon`; publishable + signed-in user = `authenticated`; secret = `service_role`, which "has the `BYPASSRLS` attribute", so "Policies never apply to a secret key".

## Our rule (project decision, not a Supabase statement)
We use **only the project URL and the publishable key**. No `sb_secret_...`, no legacy `service_role` or `anon` key, anywhere: not in Netlify env vars, code, docs, tests, fixtures, logs or the browser. The publishable key and URL are not secrets, but they still live in Netlify env vars and are served by `GET /api/config` (ADR 0010), so one place changes them.

## Secret-key handling rules from the page (why we avoid having one at all)
Never in "a web page, a public document, source code, or a bundled mobile, desktop, or CLI package", nor "a browser, even on `localhost`"; not "In a URL or a query parameter"; "Don't log a key, even one that looks invalid." A leaked one "exposes all of your project's data"; rotate per https://supabase.com/docs/guides/security/rotate-leaked-api-keys (page not read).

## Grants matter as much as RLS (affects our SQL)
- "On existing projects, a new table in `public` starts with every privilege already granted to all three roles", including `select, insert, update, delete, truncate, references, trigger`. "Adding policies doesn't take those grants back." So our `profiles` SQL starts with `revoke all` and grants back only `select`.
- "Postgres evaluates table grants first, and only then applies Row Level Security." A missing grant raises `42501`; a policy that matches nothing returns an empty result.
- "New functions are callable by every role" (EXECUTE goes to `PUBLIC`), so a `security definer` helper in `public` must have EXECUTE revoked.
- The Data API's OpenAPI root `GET /rest/v1/` "accepts only secret keys"; check a publishable key with `/auth/v1/health` or a table route.

## Unverified here
- The exact Dashboard click path and whether this project's keys are already the new type. The lead checks **Settings > API Keys**.
- Whether the legacy keys have been disabled on the project.
