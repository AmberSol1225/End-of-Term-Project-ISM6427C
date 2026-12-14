# What makes a PWA installable

Sources (read 2026-12-14):
- MDN, Making PWAs installable: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable (last modified 2026-12-10)
- web.dev, Installation: https://web.dev/learn/pwa/installation

## Requirements (MDN)
- A web app manifest linked from **every page**: `<link rel="manifest" href="manifest.json" />`.
- Chromium browsers (Chrome, Samsung Internet, Edge) require these manifest members:
  - `name` or `short_name`
  - `icons` with a **192px and a 512px** icon
  - `start_url`
  - `display` and/or `display_override`
  - `prefer_related_applications` must be `false` or absent
- Recommended: an `id` member ("Always include an `id`").
- Served over **HTTPS**, or `localhost` / `127.0.0.1` for development. `file://` does not count.
- A service worker is **not** required for installability, but "many PWAs use service workers to provide an offline experience".
- web.dev: the installability check "can take several seconds", so it may not be available as soon as the page loads.

## Display modes
- `standalone`: looks like a platform app with no browser UI. `browser`: opens as a normal tab.
- iOS/iPadOS support only `standalone`; `minimal-ui` falls back to a browser shortcut and `fullscreen` falls back to standalone (web.dev).
- `display_override` redefines the fallback order (MDN).

## Install prompt extras
- `description` and `screenshots` change the prompt on Android only into a richer dialog (MDN, web.dev).

## Our manifest decisions
`id: "/"`, `start_url: "/?source=pwa"`, `display: "standalone"`, `theme_color` and `background_color` from Sable's tokens, icons 192/512 plus a `maskable` 512, two portrait `screenshots`. See `../examples/01-manifest-check.mjs`.
