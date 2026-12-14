# Assertions, CI and flake control

Sources (read 2026-12-14):
- Playwright, Assertions: https://playwright.dev/docs/test-assertions
- Playwright, Continuous Integration: https://playwright.dev/docs/ci
- Playwright, Service Workers: https://playwright.dev/docs/service-workers

## Assertions
- **Auto-retrying assertions** retry until they pass or time out. They are async and must be awaited. The default assertion timeout is **5 seconds**. Examples: `await expect(locator).toBeVisible() / toHaveText() / toHaveCount() / toHaveAttribute()`.
- **Non-retrying assertions** (`expect(value).toBe()` and others): "Most of the time, web pages show information asynchronously, and using non-retrying assertions can lead to a flaky test. Prefer auto-retrying assertions." Use `expect.poll` or `expect.toPass` for custom retries.
- **Soft assertions:** `expect.soft(...)` records a failure without stopping the test. Use it for multi-field checks.

## CI (GitHub Actions)
- Three steps: `npm ci`, then `npx playwright install --with-deps`, then `npx playwright test`.
- **Workers:** "We recommend setting workers to '1' in CI environments to prioritize stability and reproducibility": `workers: process.env.CI ? 1 : undefined`.
- **Global timeout:** "Always set a global timeout in CI. By default a test run has no upper bound." Use `globalTimeout`, and keep any job `timeout-minutes` above it.
- **Report:** upload `playwright-report/` with `actions/upload-artifact`, `if: ${{ !cancelled() }}`.
- Caching browser binaries "is not recommended".
- **Our rules:**
  - Run with `--trace off`, and turn tracing on only to debug one failing test.
  - `forbidOnly: !!process.env.CI`.
  - **Never skip or quarantine a test to get green** (`CLAUDE.md`).

## Service workers
- Turn them off with `serviceWorkers: 'block'` when a test is not about them.
- Wait for activation with the documented snippet: check that `registration.active.state === 'activated'`, otherwise wait for `controllerchange`.
