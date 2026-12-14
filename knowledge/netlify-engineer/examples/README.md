# Netlify engineer: worked examples

Each example runs offline, with no Netlify account, no secrets and no network. Run them from this folder.

| # | File | What good looks like | Source |
|---|---|---|---|
| 1 | `01-function-handler.mjs` | A modern `Request → Response` function with `config.path`, `method` and `rateLimit`. It sets its own headers, because `[[headers]]` do not apply to functions. It answers bad input with 400, a missing recipe with 404, and an upstream failure with 502, and the error never leaks the API key. A config lint checks that `windowSize ≤ 180` and that `path` is present. | [functions get started](https://docs.netlify.com/build/functions/get-started/), [rate limiting](https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/), [headers](https://docs.netlify.com/manage/routing/headers/) |
| 2 | `02-netlify-toml-check.py` + `netlify.toml.example` | Our `netlify.toml`, with CSP and security headers for `/*`, `no-cache` for `/sw.js`, the functions folder outside `public/`, no secret names and no function rate limits. A deliberately bad file shows that all 8 checks fire. | [headers](https://docs.netlify.com/manage/routing/headers/), [env vars](https://docs.netlify.com/build/environment-variables/overview/), [functions configuration](https://docs.netlify.com/build/functions/configuration/) |
| 3 | `03-blobs-conditional-writes.mjs` | The daily cap of 10 approvals (D3) uses compare-and-swap with `onlyIfNew` and `onlyIfMatch`, so 25 racing requests produce exactly 10 wins. Three racing Approve clicks approve a proposal exactly once. | [Netlify Blobs](https://docs.netlify.com/build/data-and-storage/netlify-blobs/) |

## Commands and verified output (2026-12-14, Node 22, Python 3.13)
```
node 01-function-handler.mjs
200 / 404 / 400 / 502 paths OK; key never leaked; config lint OK
OK 01-function-handler

python3 -I 02-netlify-toml-check.py netlify.toml.example
example netlify.toml: no problems
bad netlify.toml: 8 problems found as expected
OK 02-netlify-toml-check

node 03-blobs-conditional-writes.mjs        # run 3 times: the race winner changes, the result does not
25 concurrent approvals -> 10 allowed, 15 capped
3 simultaneous Approve clicks -> ["lost-race","approved","lost-race"]
OK 03-blobs-conditional-writes
```

## Not verified here
- Example 3 tests an in-memory store built from the documented contract, not real `@netlify/blobs`. Before relying on it, test the same functions against `netlify dev` or a deploy preview.
- Whether a function rate-limit rule with `aggregateBy: ["domain"]` is enforced on the Free plan (see `docs/04`).
- Whether the Secrets Controller ("Contains secret values") is available on the Free plan.
