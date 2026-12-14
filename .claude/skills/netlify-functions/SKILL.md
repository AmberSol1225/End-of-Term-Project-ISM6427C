---
name: netlify-functions
description: "How to write this project's Netlify Functions (the only server code): the modern Request/Context signature, config (path, method, rateLimit, background), hard limits (60 s, 6 MB, 20 MB streamed), context.geo/ip, waitUntil and env vars. Use when creating, changing or reviewing anything in netlify/functions or netlify/lib."
---

# Netlify Functions

Docs read 2026-12-14: https://docs.netlify.com/build/functions/api/ , /configuration/ , /background-functions/ . Background: `docs/03-architecture.md`.

## Shape
```ts
// netlify/functions/meal.mts
import type { Config, Context } from "@netlify/functions";

export default async (req: Request, context: Context) => {
  const id = context.params.id;               // from config.path
  if (!/^\d+$/.test(id)) return Response.json({ error: "bad id" }, { status: 400 });
  // ...
  return Response.json(data, { headers: { "Cache-Control": "public, max-age=300" } });
};

export const config: Config = {
  path: "/api/meal/:id",
  method: "GET",
  rateLimit: { windowSize: 60, windowLimit: 60, aggregateBy: ["ip", "domain"] },
};
```
- One function per file in `netlify/functions/`, with shared code in `netlify/lib/`. TypeScript `.mts`.
- Routes live under `/api/*`. Validate every param; return JSON errors with correct status codes.

## Limits (cannot be raised)
| | Limit |
|---|---|
| Synchronous and streaming execution | **60 s** |
| Scheduled | 30 s |
| Background (`config.background: true`) | **15 min**, empty 202 to the client, no streaming, payload ≤ 256 KB, retried after 1 min and again after 2 min on error |
| Buffered request/response | 6 MB (binary bodies Base64, about 4.5 MB of real data) |
| Streamed response | 20 MB |
| Memory | 1024 MB (decision D3: Free plan, so no memory/vCPU tuning) |

## Context
- `context.geo`: `city`, `country.code`, `subdivision.code` (e.g. FL), `latitude`, `longitude`, `timezone`, `postalCode`. Approximate, from the IP. Use it only to pre-sort restaurants; never store it.
- `context.ip`: rate-limit keys only.
- `context.params`: path params. Read the query string from `new URL(req.url)`.
- `context.waitUntil(promise)`: work after the response (logging). It still counts toward the time limit.
- `context.site.url`, `context.deploy.context`.

## Streaming
Return `new Response(readableStream, { headers: { "content-type": "text/event-stream" } })`. Still capped at 60 s, so set your own deadline at about 50 s (see `claude-api`).

## Rate limiting (all plans)
`config.rateLimit = { windowSize, windowLimit, aggregateBy: ["ip","domain"], action?: "rate_limit" | "rewrite", to? }` → 429 when exceeded. Enforcement can lag about 10 s, so add Blobs counters where it matters (login, approvals, Claude spend).

## Env vars
`process.env.NAME` only, set in the Netlify UI. Variables defined only in `netlify.toml` are not visible to functions. Never log them (see `secrets-and-least-privilege`).

## Testing
Run locally with `netlify dev`; unit-test the handler by calling the default export with a `new Request(...)` and a fake context (see `testing-automation`).
