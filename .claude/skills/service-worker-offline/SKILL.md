---
name: service-worker-offline
description: The service worker's caching plan (pre-cached shell, stale-while-revalidate for recipe APIs, capped image cache, save-for-offline, never caching console routes) and the update flow after each deploy. Use when writing or changing sw.js, caching behaviour or offline UI.
---

# Service worker and offline

Background: `docs/02-pwa-installability.md` §2.3. File: `public/sw.js`, served with `Cache-Control: no-cache` (netlify.toml).

## Caches (versioned names; bump `VERSION` on every release)
| Cache | Contents | Strategy |
|---|---|---|
| `shell-${VERSION}` | `/`, `/index.html`, CSS, JS modules, icons, manifest, `/offline.html` | pre-cache in `install`; serve cache-first |
| `api-${VERSION}` | `GET /api/restaurants*`, `GET /api/meal/*`, `GET /api/search*` | stale-while-revalidate |
| `img` | `https://www.themealdb.com/images/*` | cache-first, **max 60 entries** (opaque responses are costly) |
| `saved` | Recipes the user saved: `/api/meal/:id` JSON + `/medium` image | cache-only until the user removes them |

## Never cache (network-only, no fallback)
`/api/agents/*`, `/api/jobs/*`, `/api/proposals/*`, `/api/me`, `/api/config`, any request to `*.supabase.co`, the auth callback and reset-password pages, every non-GET request, any request with an `Authorization` header, and any response with `Cache-Control: no-store`. The console must never be readable from cache.

## Lifecycle
- `install`: pre-cache the shell; **do not** call `skipWaiting()` automatically.
- `activate`: delete caches whose name doesn't match the current `VERSION`; `clients.claim()`.
- The page listens for `registration.waiting` and shows "New version available. Reload". On click, post `{type:"SKIP_WAITING"}`, then reload on `controllerchange`. This matters because every console approval redeploys production.
- Navigation requests that fail offline → `/offline.html` (lists saved recipes).

## Save for offline
A button on the recipe page: add the JSON and image to `saved`, then confirm with an `aria-live` status ("Saved for offline"). A "Saved" tab lists `saved` entries even offline.

## Tests
Offline test with Playwright `context.setOffline(true)`; assert that console routes are absent from `caches`; assert that old caches are deleted after a version bump (see `testing-automation`).
