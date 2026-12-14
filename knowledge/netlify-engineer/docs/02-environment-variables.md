# Environment variables (and why ours are UI-only)

Sources (read 2026-12-14):
- Environment variables overview: https://docs.netlify.com/build/environment-variables/overview/
- Environment variables and serverless functions: https://docs.netlify.com/build/functions/environment-variables/

## Facts from the docs
- **Where to set them:** "We recommend using the Netlify UI, CLI, or API, where possible, to avoid storing sensitive values in your repository."
- **`netlify.toml` variables do not reach functions:** "Environment variables declared in a Netlify configuration file (`netlify.toml`) are not available to serverless functions." The comparison table also marks file-based variables as unavailable to Functions.
- **Reading them:** inside a function, read `process.env.VARIABLE_NAME`.
- **Scopes need a paid plan:** "Scopes ... This feature is available on **Pro** and Enterprise plans." On our Free plan (D3), every variable is available to builds as well as functions. That is why no secret may ever be printed in a build step.
- **Deploy contexts:** each variable can have a separate value for Production, Deploy Previews, Branch deploys, a named `Branch`, Preview server and Local development.
- **New values need a new deploy:** "Each deploy ... uses the environment variable values that were set at the time of deployment. To apply updated environment variable values, create a new deploy." After you rotate a secret, redeploy.
- **Read-only runtime variables:** `URL`, `SITE_NAME` and `SITE_ID` are reserved, and you cannot override them.
- **Naming rules:**
  - A key may contain only letters, digits and underscores, and must start with a letter.
  - A key can be up to 255 characters; a value up to 5,000 characters.
  - In Lambda compatibility mode, all variables together must fit in 4 KB. The modern functions API removes that limit.
- **Precedence:** "Environment variables set in `netlify.toml` override environment variables set with the same key name using the Netlify UI, CLI, and API." This applies to builds. Never define a secret's name in `netlify.toml`, even as a placeholder.
- **Audit:** changes made in the UI, CLI or API are recorded in the team audit log.
- **Secret values:** the "Contains secret values" option (Secrets Controller) exists. Which plan it needs is **unverified for the Free plan**; check the Secrets Controller page before relying on it.

## Our variables (names only, never values)
| Name | Used by | Notes |
|---|---|---|
| `ANTHROPIC_API_KEY` | chat and job functions | Set a spend limit in the Claude Console as well |
| `GITHUB_TOKEN` | approve function | Fine-grained token: this repo only, Contents read/write (D4) |
| `CONSOLE_PASSWORD_HASH` | (removed) | Removed by ADR 0009 (Supabase Auth replaces the password gate). Do not create it |
| `SESSION_SECRET` | (removed) | Removed by ADR 0009 (no own session cookie any more). Do not create it |
| `SUPABASE_URL` | `/api/config`, role gate | Public project URL, **not a secret** (it ships to the browser). Set it so functions can verify tokens |
| `SUPABASE_PUBLISHABLE_KEY` | `/api/config`, role gate | Public `sb_publishable_...` key, **not a secret** (RLS protects the data). Never put `sb_secret_` or `service_role` keys in Netlify |
| `INTERNAL_SECRET` | background-job trigger | Lets one function call another |
| `MEALDB_API_KEY` | mealdb client | Optional: the supporter key. Falls back to the test key `1` |

The example `02-env-and-headers-check.mjs` fails if any of these names is assigned in `netlify.toml`.
