# Worked examples: installable, offline-first PWA

`site/` is a minimal app that does the three things this role owns: a valid manifest, a service worker with an offline shell that never caches the Console, and install UI for Android (`beforeinstallprompt`) and iPhone (help sheet). Node 22; example 2 uses the Playwright library and its Chromium.

```bash
node knowledge/mobile-pwa-expert/examples/make-icons.mjs            # writes site/icons/*.png (already committed)
node knowledge/mobile-pwa-expert/examples/01-manifest-check.mjs
node knowledge/mobile-pwa-expert/examples/02-offline-and-install-ui.mjs
```

| File | Shows what good looks like |
|---|---|
| `site/manifest.webmanifest` | Every Chromium-required member from MDN plus `id`, `description`, a maskable icon and `prefer_related_applications: false`. |
| `site/index.html` | Manifest + `apple-touch-icon` links, `viewport-fit=cover` with safe-area padding, the iOS help shown only in `display-mode: browser`. |
| `site/install.js` | Saves `beforeinstallprompt`, uses it once, hides the button on `appinstalled`; iOS detection only for the help sheet. |
| `site/sw.js` | Versioned shell cache, old caches deleted on `activate`, `SKIP_WAITING` message for the update flow, network-first navigations with offline fallback, and a NEVER_CACHE list for `/console` and auth/agent APIs. |
| `01-manifest-check.mjs` | A checker for the MDN installability members; also catches a bad manifest. |
| `02-offline-and-install-ui.mjs` | Real browser proof: shell pre-cached, offline reload works, `/console/` fails offline (not cached), iPhone UA sees the help sheet. |

Verified output (2026-12-14):
```
manifest OK
OK 01-manifest-check
pre-cached: [ '/', '/index.html', '/install.js', '/manifest.webmanifest', '/icons/icon-192.png' ]
offline reload: shell rendered
offline /console/: failed
iPhone UA, browser mode: Add to Home Screen help visible
OK 02-offline-and-install-ui
```
Limits: Chromium with an iPhone user agent is not Safari. Real-device checks on an iPhone and an Android phone are still required (see `testing-automation`).
