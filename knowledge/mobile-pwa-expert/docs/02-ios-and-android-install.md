# Installing on iPhone and Android

Sources (read 2026-12-14):
- web.dev, Installation: https://web.dev/learn/pwa/installation (updated 2024-09-20)
- MDN, Making PWAs installable: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable

## iOS and iPadOS
- "A browser prompt to install your PWA doesn't exist on iOS and iPadOS." Users add it from the **Share menu → Add to Home Screen**, confirm the (editable) name, then tap **Add** (web.dev).
- MDN: on iOS 16.4 and later, PWAs can be installed from the Share menu in Safari, Chrome, Edge, Firefox and Orion; on 16.3 and earlier only Safari.
- Add `<link rel="apple-touch-icon" href="/icons/ios.png">`. Without it, the home-screen icon is a screenshot of the page (web.dev).
- iOS home-screen apps appear in Spotlight and App Library but lack badging and app shortcuts (web.dev).
- So our app shows its **own help sheet** on iOS when not running standalone.

## Android
- Chrome on devices with Google Mobile Services, and Samsung Internet on Samsung devices, install a **WebAPK**: a real launcher entry, listed in Settings → Apps, can update its icon/metadata (web.dev, MDN).
- Firefox, Edge, Opera, Brave and Samsung Internet on other devices create a **browser-badged shortcut** without those capabilities.
- Chromium fires `beforeinstallprompt` when the app is installable, so we can show our own Install button.

## Detecting "already installed"
- web.dev: show manual install instructions only in browser mode, using `@media (display-mode: browser)`. In JS use `matchMedia('(display-mode: standalone)').matches` (iOS also exposes the non-standard `navigator.standalone`).

## App stores (only if needed)
- Google Play through a Trusted Web Activity (Bubblewrap / PWABuilder); Apple App Store through a WKWebView wrapper (web.dev). For us this is the Capacitor/wrapper decision in `docs/02-pwa-installability.md`, and it needs TheMealDB's supporter key first.
