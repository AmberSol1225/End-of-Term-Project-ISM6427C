# Emulation: phones, media features, offline

Source (read 2026-12-14): Playwright, Emulation, https://playwright.dev/docs/emulation

- **Devices:** `devices['iPhone 13']`, `devices['Pixel 7']` and others set "userAgent", "screenSize", "viewport" and "hasTouch". The registry is linked from the page.
- **Platform caveat:** "Pre-configured devices assume a specific platform." The iPhone descriptors default to WebKit. Our offline tests run the iPhone *viewport* on Chromium, because service workers are Chromium-only in Playwright (docs/service-workers: "Service workers are only supported on Chromium-based browsers").
- **`isMobile`:** "Whether the meta viewport tag is taken into account and touch events are enabled."
- **Media features:**
  - `colorScheme: 'dark' | 'light' | 'no-preference'`.
  - "The `reducedMotion`, `forcedColors` and `contrast` options emulate the `prefers-reduced-motion`, `forced-colors` and `prefers-contrast` media features", with values `reduce`, `active` and `more`.
  - `page.emulateMedia({...})` changes them for one page.
  - `prefers-reduced-transparency` is not in that list. The UI designer's example 2 sets it through the Chrome DevTools Protocol (`Emulation.setEmulatedMedia`), and that only works in Chromium.
- **Offline:**
  - `offline: true` in config, or `context.setOffline(true)` during a test.
  - "Offline emulation affects HTTP requests, such as page navigations, `fetch()` and `XMLHttpRequest`."
  - Do not rely on it for WebSocket behaviour. We use SSE over fetch, so it does apply to us.
- **Locale and timezone:** `locale: 'es-US'` and `timezoneId: 'America/New_York'` cover Spanish dish names and Miami time.
