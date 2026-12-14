# Custom install UI: beforeinstallprompt, Navigator.install() and <install>

Sources (read 2026-12-14):
- web.dev, Installation prompt: https://web.dev/learn/pwa/installation-prompt
- MDN, Making PWAs installable (Installation from web UI): https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable

## beforeinstallprompt (Chromium desktop + Android)
web.dev's three steps: listen for `beforeinstallprompt`, save it, trigger it from your UI.
```js
let deferredPrompt;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();          // stop the default mini-infobar
  deferredPrompt = e;          // keep it for later
  showInAppInstallPromotion(); // reveal our Install button
});
installButton.addEventListener('click', async () => {
  deferredPrompt.prompt();
  const { outcome } = await deferredPrompt.userChoice; // 'accepted' | 'dismissed'
  deferredPrompt = null;       // "The deferredPrompt can only be used once."
});
```
The event does **not** fire if the app is already installed (desktop/WebAPK), the app fails the criteria, or the device can't install (e.g. kiosk mode).

## Newer options (MDN, 2026)
- `<install>` element: "a declarative mechanism to create your own PWA install buttons ... requiring no JavaScript for basic installation".
- `Navigator.install()`: programmatic, similar to `<install>`.
- MDN now says `beforeinstallprompt` "is an older mechanism ... and should only be used as a fallback for non-supporting browsers".
- Plan: feature-detect `'install' in navigator` first, then fall back to `beforeinstallprompt`, then to the iOS help sheet. Check browser support before relying on the new APIs (unverified for current Safari and Chrome on Android).

## Fallback for iOS
"If the browser doesn't support the `beforeinstallprompt` or the event does not fire, there is no other way to trigger the browser's installation prompt." Show instructions, but only in browser mode:
```css
#installInstructions { display: none }
@media (display-mode: browser) { #installInstructions { display: block } }
```

## Where to prompt
After a moment of value (web.dev suggests after a critical journey). For us: after the user saves their first recipe, never on first load.
