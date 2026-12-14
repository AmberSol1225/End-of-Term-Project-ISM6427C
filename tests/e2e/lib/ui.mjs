// Browser helpers shared by the UI specs. Plain Playwright library calls, no @playwright/test.
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

export const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
export const DESKTOP = { viewport: { width: 1280, height: 800 } };
export const IOS_SAFARI_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";

/** Wait until a locator is visible, or fail with a message naming what was expected (never silently skip). */
export async function see(locator, label, timeout = 8000) {
  try {
    await locator.first().waitFor({ state: "visible", timeout });
  } catch {
    throw new Error(`expected to see: ${label} (not visible after ${timeout} ms)`);
  }
}

export async function gone(locator, label, timeout = 5000) {
  try {
    await locator.first().waitFor({ state: "hidden", timeout });
  } catch {
    throw new Error(`expected NOT to see: ${label}`);
  }
}

/** goto + a clear failure when the page itself is missing (404) instead of a vague selector timeout later. */
export async function open(page, path) {
  const res = await page.goto(path, { waitUntil: "domcontentloaded" });
  if (!res || res.status() >= 400) throw new Error(`page ${path} answered ${res ? res.status() : "nothing"}: the page is not built yet`);
  return res;
}

export async function noHorizontalScroll(page, label) {
  const { sw, iw } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  if (sw > iw + 1) throw new Error(`${label}: horizontal scroll (content ${sw}px wide in a ${iw}px viewport)`);
}

export const bodyText = (page) => page.evaluate(() => document.body.innerText);

/** Words the copy rules forbid (docs/ux/flows-and-copy.md 0.3). "popularity" in a denial ("isn't based on popularity") is fine. */
export const FORBIDDEN_CLAIMS = /\b(trending|top[- ]rated|most popular|rating|ratings|stars?|healthy|allergy[- ]friendly|gluten[- ]free|halal|kosher|vegan)\b/i;

const WCAG = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/**
 * Run axe on the page in its current state. Returns {violations, summary}. Callers decide what fails:
 * the must-pass pages allow none, every other page allows no serious or critical ones.
 */
export async function axe(page) {
  const AxeBuilder = require("@axe-core/playwright").default ?? require("@axe-core/playwright");
  const results = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  const summary = results.violations.map((v) => `${v.impact} ${v.id} (${v.nodes.length}): ${v.nodes.slice(0, 2).map((n) => n.target.join(" ")).join(" | ")}`);
  return { violations: results.violations, summary };
}

/** Wait for the SPA to settle: no pending network for a moment. */
export async function settle(page) {
  await page.waitForLoadState("networkidle").catch(() => {});
}
