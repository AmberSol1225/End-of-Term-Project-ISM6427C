# Service worker lifecycle and scope

Source (read 2026-12-14): web.dev, Service workers: https://web.dev/learn/pwa/service-workers. Further: MDN Service Worker API https://developer.mozilla.org/docs/Web/API/Service_Worker_API, web.dev lifecycle https://web.dev/articles/service-worker-lifecycle

- **Role:** the service worker "acts as a network proxy, even if the user is offline" and decides whether to serve from the Cache Storage API, the network, or generate a response.
- **First visit:** "the first time a user opens your PWA, all its network requests go directly to your server because the service worker doesn't have control of your pages yet."
- **Register:** `if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js');`
- **Scope:** the folder the file lives in. `/sw.js` controls the whole site; `/app/sw.js` only `/app/...`. "Only one service worker is allowed per scope."
- **Install → activate:** `install` fires once after a successful parse. By default an activated worker does not control the page that registered it "until the next time you navigate to that page". (`clients.claim()` changes that.)
- **Updates:** a new version installs when the file is **byte-different**, then **waits** until no client uses the old one. "Refreshing a page or reopening the PWA won't make the new service worker take control." That is why our app shows "Update available" and posts `SKIP_WAITING`, then reloads on `controllerchange`.
- **Lifespan:** the browser stops idle workers after a few seconds; "in-memory state might not persist between runs", so keep state in Cache Storage or IndexedDB.
- **Default behaviour:** "the service worker file itself has no behavior. It won't cache or serve any resources" until you write the code.

## Our rules (from `service-worker-offline`)
Pre-cache the app shell; stale-while-revalidate for `/api/meal` and `/api/restaurants`; cap the image cache at 60; **never** cache `/console`, `/api/agents*`, `/api/login`, `/api/jobs*`, `/api/proposals*`; delete old caches in `activate`.
