# QA engineer: worked examples (a real Playwright Test suite)

A tiny test app (`app/`) plus a Playwright Test suite that shows what good tests look like for this project. It runs on two phone profiles, mocks every API call, runs axe, and tests offline through a real service worker.

| File | What it shows | Source |
|---|---|---|
| `playwright.config.mjs` | Two phone projects (Pixel 7, and an iPhone 13 viewport on Chromium), `webServer`, `globalTimeout`, 1 worker on CI, `forbidOnly`, `trace: "off"`. | [ci](https://playwright.dev/docs/ci), [emulation](https://playwright.dev/docs/emulation) |
| `tests/01-mock-api.spec.mjs` | `page.route` + `route.fulfill({ json })` with the **recorded** TheMealDB fixture. Covers success with the attribution link, 502 → friendly copy → Retry, an empty `{meals: []}` → the empty state, and a hostile meal name rendered as text. | [mock](https://playwright.dev/docs/mock) |
| `tests/02-accessibility.spec.mjs` | An axe scan with WCAG A/AA tags plus `wcag22aa`, run on the loaded state. A target-size check that axe cannot do. | [accessibility-testing](https://playwright.dev/docs/accessibility-testing) |
| `tests/03-offline.spec.mjs` | Waits for the service worker to activate (the documented snippet), mocks with `context.route` (which sees the worker's own requests), then goes offline and reloads: the shell, the offline banner and the cached recipes all still show. | [service-workers](https://playwright.dev/docs/service-workers), [emulation#offline](https://playwright.dev/docs/emulation) |
| `serve.mjs` | A static server whose `/api/*` deliberately returns 503, so an unmocked call fails loudly instead of reaching TheMealDB. | — |

## How to run
In the real repo these packages are devDependencies. Here they were installed in a scratch folder at Playwright 1.63.0, the same version as the browsers already in this container:
```bash
npm i -D @playwright/test@1.63.0 @axe-core/playwright
npx playwright test --trace off
```

## Verified output (2026-12-14)
```
Running 14 tests using 2 workers
  ✓ [android-pixel7] › 01-mock-api › renders recipes from a recorded TheMealDB fixture and credits TheMealDB
  ✓ [android-pixel7] › 01-mock-api › shows a friendly error, then recovers on Retry
  ✓ [android-pixel7] › 01-mock-api › an empty result ({meals: []}) shows the empty state
  ✓ [android-pixel7] › 01-mock-api › a hostile meal name is rendered as text, never as HTML
  ✓ [android-pixel7] › 02-accessibility › no automatically detectable WCAG 2.2 A/AA violations
  ✓ [android-pixel7] › 02-accessibility › every link and button is at least 24x24 CSS px
  ✓ [android-pixel7] › 03-offline › after one online visit, the shell and last recipes work offline
  … the same 7 on [iphone13-viewport]
  14 passed (2.6s)
```

**Two lessons recorded while building these:**
1. **The first run failed 2 tests: Retry after an error.** The service worker had taken control, so the second `/api/recipes` request came *from the worker*, and `page.route` cannot see requests from the worker. The mock-only tests now use `test.use({ serviceWorkers: "block" })`; the offline test uses `context.route`. This is documented in `docs/01`.
2. **The XSS test was shown to fail when it should.** Changing `a.textContent` to `a.innerHTML` in `app/index.html` made "a hostile meal name…" fail (`toBeVisible() failed`). The change was then reverted. A security test that cannot fail proves nothing.

## Not verified here
- Real WebKit and Safari behaviour: no WebKit build is installed in this container, and Playwright supports service workers only in Chromium. Use the real-device checklist.
- The `wcag22aa` tag depends on the axe-core version; 4.14.1 was used here.
