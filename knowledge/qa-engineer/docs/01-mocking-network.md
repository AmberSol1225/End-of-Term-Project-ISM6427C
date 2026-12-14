# Mocking the network (TheMealDB, Claude, GitHub never called in tests)

Source (read 2026-12-14): Playwright, Mock APIs, https://playwright.dev/docs/mock (plus Service Workers, https://playwright.dev/docs/service-workers)

- **`page.route(pattern, handler)` intercepts requests**, and `route.fulfill({ json })` answers them, so "No requests to the API will be made." Mock **before** `page.goto`.
- **Modifying a real response:** `route.fetch()`, then `route.fulfill({ response, json })`. We do **not** use this for TheMealDB in CI, because it calls the real API.
- **HAR replay:**
  - `page.routeFromHAR(file, { url, update })`.
  - Record once with `update: true`, commit the file, then replay with `update: false`.
  - "HAR replay matches URL and HTTP method strictly. For POST requests, it also matches POST payloads strictly."
  - This is useful for the Claude SSE stream fixture.
- **Service-worker trap (learned in this repo):**
  - Requests made by a service worker "are reported through the BrowserContext": "`browserContext.route()` sees the request". `page.route()` does **not**.
  - Once our SW controls the page, its `/api/recipes` fetch bypasses `page.route`.
  - Either block SWs in mock-only tests (`test.use({ serviceWorkers: "block" })`) or mock with `context.route`.
  - "Requests for updated Service Worker main script code currently cannot be routed."
- **Abort third-party image requests** with `route.abort()`, or fulfil them with a tiny SVG, so tests never reach `themealdb.com`.

## Project rules (from `CLAUDE.md` and the testing-automation skill)
- Tests mock TheMealDB, Claude and GitHub. Fixtures are real recorded responses, with the request URL listed in the fixture's README (see `knowledge/mealdb-api-expert/examples/fixtures/`).
- Every mocked flow covers success, `{"meals":null}`, a 5xx error with Retry, and hostile text: a meal name containing HTML must render as text.
