// Playwright Test config for the worked examples. Run with: npx playwright test --trace off
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  timeout: 30_000,
  globalTimeout: 10 * 60_000,              // docs/ci: always set a global timeout in CI
  workers: process.env.CI ? 1 : undefined, // docs/ci: 1 worker on CI for stability
  forbidOnly: !!process.env.CI,
  reporter: [["list"]],
  use: { baseURL: "http://localhost:4173", trace: "off" },
  webServer: { command: "node serve.mjs", url: "http://localhost:4173", reuseExistingServer: !process.env.CI },
  projects: [
    { name: "android-pixel7", use: { ...devices["Pixel 7"] } },
    // iPhone viewport, touch and UA on Chromium: service workers are Chromium-only in Playwright
    // (docs/service-workers). Real WebKit behaviour stays on the real-device checklist.
    { name: "iphone13-viewport", use: { ...devices["iPhone 13"], browserName: "chromium" } },
  ],
});
