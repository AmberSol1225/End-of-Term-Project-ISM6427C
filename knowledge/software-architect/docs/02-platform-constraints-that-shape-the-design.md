# Netlify platform constraints that shape our architecture

Sources (read 2026-12-14). The netlify-engineer's knowledge holds the detailed notes:
- Functions configuration and limits (Config `path`, `method`, `rateLimit`, `background`): https://docs.netlify.com/build/functions/configuration/
- Functions environment variables: https://docs.netlify.com/build/functions/environment-variables/
- Headers: https://docs.netlify.com/manage/routing/headers/
- Rate limiting: https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/
- Background functions: https://docs.netlify.com/build/functions/background-functions/
- Netlify Blobs: https://docs.netlify.com/build/data-and-storage/netlify-blobs/
- Environment variables: https://docs.netlify.com/build/environment-variables/overview/

| Constraint (from the docs) | Design consequence |
|---|---|
| Synchronous functions time out at **60 s**. Buffered responses are limited to **6 MB**; streamed responses to **20 MB**. | Chat is streamed (SSE) and capped. Long agent work runs as a background job. |
| Background functions run up to **15 min**, return an immediate **202** with no body, and are retried after 1 min, then 2 more minutes. | Jobs must be idempotent. Progress lives in Blobs and the browser polls `/api/jobs/:id`. |
| Blobs are **eventually consistent** by default (changes propagate within 60 s). `strong` consistency is opt-in. Conditional writes use `onlyIfNew`/`onlyIfMatch` with ETags. | Approvals, counters and sessions use strong reads plus conditional writes. The cache tolerates staleness. |
| Variables set in `netlify.toml` do **not** reach functions. Scoping variables needs a paid plan (D3: we're on Free). A changed value needs a redeploy. | Secrets are set in the UI and read only in functions. Every function can read every variable, so code review is the guard. |
| Custom headers from `netlify.toml` don't apply to function responses. | Each function sets its own security headers (`no-store` and so on). |
| Rate-limit rules in code (`config.rateLimit`) work on all plans. | Every public `/api/*` function declares a rate limit. |

## Boundaries that follow (D1)
Browser → `/api/*` only. Functions → TheMealDB, Claude and GitHub. Shared logic → `netlify/lib/`. State → Blobs. There is no other server, database or queue. Adding one is a D1 change and needs the project lead.
