# 0007. Build gate before publish

## Status
proposed (software-architect, 2026-12-14). Security review found a blocking issue; see `docs/security-review-2026-12-14.md` §2 before accepting.

## Context
Approve commits straight to `main` and Netlify deploys it (ADR 0002). The approve function already rejects disallowed paths, oversize files, secrets and JSON that does not parse. It does not run the full schema check for `data/restaurants.json` or the unit tests, so a proposal can still be valid JSON with a bad shape (a missing `idMeal`, a broken `sources` URL, a wrong `rank`), and that breaks the live app. Netlify runs the configured build command for every deploy. When the build command fails, the deploy fails and is not published, and the previous production deploy stays live. This behaviour was not re-checked against the live Netlify docs this session; see `docs/03` §3.6.

## Decision
We will make the Netlify build command a gate that must pass before anything is published:
`node scripts/validate-data.mjs && npm run test:unit && node scripts/build-agents.mjs`.
`scripts/validate-data.mjs` will parse `data/restaurants.json` with `JSON.parse` (never `eval` or `import`), validate it against the same schema module the approve function uses, and exit non-zero with a plain message on the first failure. `npm run test:unit` runs Vitest with every outside service mocked. All three steps read no environment variables except named non-secret ones. The approve function will also run the same schema validator before it commits, so most bad data is stopped before it reaches `main`.

## Consequences
A bad approval usually fails the build instead of reaching users, and production keeps serving the last good deploy. The bad commit is still on `main`, so every later build, including the next approval, fails until a human reverts it. The console must say "Committed; deploy may have failed, check Netlify" rather than "Deployed". Builds take longer and use more credits, and failed builds still count against the 10-a-day approval cap. Dev dependencies (`vitest`) must be installed in the Netlify build. **Security concern (blocking):** on the Free plan every secret is present in the build environment (ADR 0003), and `tests/**` is on the console allow-list. Running the unit tests in the Netlify build would execute agent-proposed code next to `ANTHROPIC_API_KEY` and `GITHUB_TOKEN`. This ADR must not be accepted as written until the project lead picks one of the options in the security review. `scripts/validate-data.mjs` itself sits under the hard-denied `scripts/**` and is safe to run.
