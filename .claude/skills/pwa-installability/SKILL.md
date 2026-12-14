---
name: pwa-installability
description: Making the app installable on iPhone and Android (manifest members, icons, apple-touch-icon, Android install button vs the iOS Share-menu help sheet, standalone detection, safe areas) and deciding when Capacitor is needed. Use when editing the manifest, icons, install UI or anything about home-screen behaviour.
---

# PWA installability

Source: MDN *Making PWAs installable* (read 2026-12-14). Background: `docs/02-pwa-installability.md`.

## Requirements
- `<link rel="manifest" href="/manifest.webmanifest">` on **every** page; served over HTTPS (Netlify) or localhost.
- Chromium needs: `name` or `short_name`; `icons` with **192 and 512** px; `start_url`; `display` and/or `display_override`; `prefer_related_applications` false or absent. Add `id`.
- Add `description` and `screenshots` (`form_factor: "narrow"`) for the richer Android install sheet.
- iOS extras in `<head>`: `<link rel="apple-touch-icon" href="/icons/apple-touch-icon-180.png">`, `<meta name="theme-color">`, `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">` (never `maximum-scale` / `user-scalable=no`).
- Provide a 512 px `purpose: "maskable"` icon with the logo inside the central 80% safe zone.

## Install UI
- Detect installed: `matchMedia('(display-mode: standalone)').matches || navigator.standalone === true`.
- **Android/Chromium:** feature-detect the declarative `<install>` element and `navigator.install()`; fall back to `beforeinstallprompt` (call `preventDefault()`, keep the event, call `prompt()` from our Install button).
- **iOS (Safari, and Chrome/Edge/Firefox since iOS 16.4):** no install event exists. Show a dismissible sheet: "Tap Share, then Add to Home Screen". Show it at most once per 14 days, and never in standalone mode.
- Since iOS 26, sites added to the Home Screen open as web apps by default.

## Platform limits (tell users the truth)
- iOS web push only works after install (iOS 16.4+) and always shows a notification; no Background Sync/Fetch on iOS.
- Safari's 7-day storage deletion does not hit Home Screen apps that are used, but saved recipes should still be re-downloadable.

## Standalone polish
- Pad fixed bars with `env(safe-area-inset-top/bottom)`.
- Provide in-app back navigation (there is no browser back button in standalone mode).
- `theme_color` matches the header in light mode; set `<meta name="theme-color" media="(prefers-color-scheme: dark)">` if a dark theme exists.

## Capacitor decision
Stay a PWA. Revisit only if one of these becomes a requirement: an App Store listing; push to iPhone users who have not installed the app; native APIs Safari lacks. A store build would also need TheMealDB's supporter key, must not include the Agent Console, and must avoid looking like a wrapped website (Apple guideline 4.2).

## Verify
Chrome DevTools → Application → Manifest (no errors); real iPhone and Android install; Playwright checks (see `testing-automation`). Lighthouse 12+ has no PWA category, so do not look for a PWA score.
