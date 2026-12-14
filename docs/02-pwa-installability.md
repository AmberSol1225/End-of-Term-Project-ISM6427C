# 2. Making the app installable on iPhone and Android (PWA), and when to wrap it with Capacitor

> Research brief for the agent team. Read on 2026-12-14.

## 2.1 Minimum to be installable (from MDN)

1. **A web app manifest** linked from **every page**: `<link rel="manifest" href="/manifest.webmanifest">`.
2. **Chromium browsers (Chrome, Edge, Samsung Internet) require** these manifest members:
   - `name` or `short_name`
   - `icons` with a **192px and a 512px** icon
   - `start_url`
   - `display` and/or `display_override`
   - `prefer_related_applications` must be `false` or absent
   - Recommended: an `id`.
3. **HTTPS** (or `localhost` / `127.0.0.1` in development). Netlify serves HTTPS on every site and deploy preview, so this comes for free.
4. **Service worker:** MDN says it is *not* required for installability; it is what gives offline support. Chrome dropped its fetch-handler requirement for menu installs in Chrome 108 (mobile) and 112 (desktop). We still want one, for offline recipes.
5. `description` and `screenshots` in the manifest make the **Android** install prompt richer.

### Manifest for this app

```json
{
  "id": "/",
  "name": "SoFlo Plates: Cook South Florida's Favorite Dishes",
  "short_name": "SoFlo Plates",
  "description": "Pick a South Florida restaurant, see its signature dishes and cook them at home.",
  "start_url": "/?source=pwa",
  "scope": "/",
  "display": "standalone",
  "background_color": "#ffffff",
  "theme_color": "#0b7a75",
  "icons": [
    { "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png" },
    { "src": "/icons/icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
  ],
  "screenshots": [
    { "src": "/screens/home-narrow.png", "sizes": "1080x1920", "type": "image/png", "form_factor": "narrow" }
  ]
}
```

(The app name is **SoFlo Plates**, as in `public/manifest.webmanifest`.) Also add for iOS: `<link rel="apple-touch-icon" href="/icons/apple-touch-icon-180.png">`, `<meta name="theme-color">`, and `viewport-fit=cover` with CSS `env(safe-area-inset-*)` padding, so content clears the notch in standalone mode.

## 2.2 How install works on each platform

| | Android (Chrome / Samsung Internet) | iPhone / iPad (iOS / iPadOS) |
|---|---|---|
| How the user installs | Browser install banner or menu, **or our own Install button** (via `beforeinstallprompt`) | **Share → Add to Home Screen**, by hand. Since iOS 16.4 this also works from Chrome, Edge, Firefox and Orion on iOS, not only Safari. |
| Programmatic install prompt | Yes. MDN now also documents the newer declarative `<install>` element and `navigator.install()`; use `beforeinstallprompt` only as a fallback and feature-detect all three | **No.** Safari does not fire `beforeinstallprompt`. Show our own "How to install" sheet with the Share-menu steps when we detect iOS and not standalone. |
| What install creates | A real app (WebAPK) in the launcher and settings, but only on Chrome with Google Mobile Services and Samsung Internet on Samsung; other browsers make a browser-badged shortcut | A Home Screen web app. Since iOS 26, every site added to the Home Screen opens as a web app by default, even without a manifest; the user can turn "Open as Web App" off. |
| Push notifications | From the browser tab, no install needed | **Only after install** (iOS 16.4+), with permission asked from inside the installed app; always visible (no silent push) |
| Background Sync / Fetch | Supported in Chrome | **Not supported** |
| Storage | Normal quota | Safari deletes script-written storage for sites not interacted with in 7 days. Home Screen apps keep their own usage counter, so an app the user opens is not hit by that. |

Detect "already installed": `matchMedia('(display-mode: standalone)').matches || navigator.standalone === true` (the second is iOS-only).

## 2.3 Service worker plan (offline kitchen use)

**Deny by default.** The service worker caches only the requests listed in the first table. Every other request is left alone: the `fetch` handler returns without calling `respondWith()`, so the browser goes straight to the network and nothing is stored. Adding a new route to the cache means adding a row here and a test, not editing a deny list.

**Cached (explicit allow-list, same-origin `GET` only unless noted):**

| Request | Strategy | Notes |
|---|---|---|
| App shell: `/`, `/index.html`, `/offline.html`, the listed CSS and JS modules, `/manifest.webmanifest`, `/icons/*` | Pre-cache at install from a fixed URL list, versioned cache name | Bump the version on deploy; delete old caches in `activate` |
| `GET /api/restaurants`, `GET /api/restaurants/:slug`, `GET /api/meal/:id`, `GET /api/search?q=` | Stale-while-revalidate | Fast and works offline; refreshes in the background. Store only `200` responses without `Cache-Control: no-store` or `private` |
| Meal images (`https://www.themealdb.com/images/...`, cross-origin) | Cache-first, capped (e.g. 60 entries) | The cached responses are opaque. Keep the cap small: opaque responses count heavily against quota. |
| Navigations to app pages (not `/console*`) | Network first; offline → cached `/index.html` (client router) or `/offline.html` | Only the shell response is served from cache; the network response is not stored |
| "Save for offline" recipes | Explicit user action → put the `/api/meal/:id` JSON plus the `/medium` image in a named cache | Kept until the user removes them |

**Never cached (network only, no cache fallback).** Deny-by-default already covers these. They are listed so tests can assert they never appear in Cache Storage, and so a later change to the allow-list cannot catch them by accident. The list matches `docs/04-agent-console-and-security.md` §4.7 and the `service-worker-offline` skill:

- `/api/agents/*` (agent list, chat, job creation)
- `GET /api/jobs/*` (job status: private, and changes every few seconds)
- `GET /api/proposals/*` and every `/api/proposals/*/approve` or `/reject`
- `GET /api/me` and `GET /api/config` (session role and Supabase settings; sign-in is Supabase Auth, ADR 0009/0010, so `/api/login` and `/api/logout` no longer exist)
- any request to `*.supabase.co`: the service worker must not intercept these at all (no `respondWith`; let the browser pass them straight through)
- the auth pages and callbacks, `/auth/*`
- `/api/agent-job-run` (internal background route, ADR 0006; the browser never calls it)
- `/console` and `/console/*` pages
- every non-`GET` request, and any response with `Cache-Control: no-store` or `private`, or with a `Set-Cookie` header

Unverified: "Continue with Google" inside an installed iOS home-screen app needs a real-device test. The PKCE sign-in must finish in the same browser context that started it, and the redirect may open in Safari instead of the standalone app.

The worked example `knowledge/mobile-pwa-expert/examples/site/sw.js` still answers any unlisted same-origin `GET` from the cache when there is a hit (`caches.match` for everything not on its deny list). Production `public/sw.js` must follow this section instead.

Show an update toast ("New version available, Reload") when a new service worker is waiting. This matters because every approved agent change causes a redeploy (see doc 4).

Hand-written service worker (about 100 lines) or Workbox: either is fine. Workbox adds a build step but gives tested strategies.

## 2.4 When you would need a native wrapper (Capacitor) instead

**Stay a PWA (recommended for this project)** while the needs are: browse, read recipes, offline cache, home-screen icon, optional push for installed users.

**Move to Capacitor** (same web code inside a native iOS/Android shell) when one of these becomes a hard requirement:

1. **Listing in the Apple App Store** (or the Play Store with native features). Note that TheMealDB says app-store releases need a supporter key.
2. **Push to every iPhone user**, including people who never add the site to the Home Screen.
3. **Native device APIs** that Safari does not expose: background tasks, Background Sync/Fetch, rich notifications with images and action buttons on iOS, HealthKit, native share/contacts integrations, biometric login.
4. **Reliable long-term offline storage** on iOS without relying on Home Screen use.

Caveats:
- Capacitor has first-class PWA support, so one codebase can ship as both.
- Apple may reject apps that are just a wrapped website (App Store Review Guideline 4.2, "Minimum Functionality"). A wrapped app needs app-like UX and ideally native features.
- PWABuilder can package a PWA for the Play Store, Microsoft Store and the iOS App Store; community reports say iOS push is weaker through PWABuilder than through Capacitor.
- **The Agent Console should never ship inside a store build.** It is an internal tool that belongs only on the web deploy.

## Sources

Read in full (2026-12-14):
- MDN, *Making PWAs installable* (modified 2026-12-10): https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable

Search excerpts:
- Apple, *Sending web push notifications in web apps and browsers*: https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers
- WebKit, *Web Push for Web Apps on iOS and iPadOS* (iOS 16.4): https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/ (cited by the next two)
- Progressify, *PWA on iPhone: What Works, Limits and iOS Push* (cites WebKit's Safari 26 notes, https://webkit.org/blog/17333/webkit-features-in-safari-26-0/): https://daftplug.com/blog/progressive-web-app-pwa/pwa-on-iphone-limits-push-notifications/
- MobiLoud, *Do Progressive Web Apps Work on iOS? (2026)*: https://www.mobiloud.com/blog/progressive-web-apps-ios/
- MDN, `beforeinstallprompt` (not supported in Safari): https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeinstallprompt_event
- Capacitor, *Building Progressive Web Apps*: https://capacitorjs.com/docs/web/progressive-web-apps
- Wappler community thread on Capacitor and App Store acceptance (practitioner opinions): https://community.wappler.io/t/confused-about-capacitor-for-ios-mobile-use/50171
- Reddit r/PWA, *PWABuilder vs Capacitor push on iOS* (anecdotal): https://www.reddit.com/r/PWA/comments/1jy8re9/pwabuilder_vs_capacitor_push_notification_support/
- OpenPWA, *Lighthouse after the PWA category* (Chrome 108/112 fetch-handler change): https://openpwa.net/reference/performance/lighthouse/
- PWABuilder docs: https://docs.pwabuilder.com/

Still to check: App Store Review Guideline 4.2 text (https://developer.apple.com/app-store/review/guidelines/#minimum-functionality). It was not fetched this session.
