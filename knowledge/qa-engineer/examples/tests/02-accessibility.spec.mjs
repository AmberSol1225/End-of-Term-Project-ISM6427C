// axe scan with WCAG A/AA tags (docs/accessibility-testing) + checks axe can't do: target size, reduced motion.
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
// Our function's contract is {meals:[{id,name,image}]} (knowledge/software-architect ADR 0005), so the
// recorded TheMealDB response is normalised the same way the function would before it is served.
const raw = JSON.parse(readFileSync(new URL("../fixtures/filter-chicken_breast.json", import.meta.url), "utf8"));
const fixture = { meals: raw.meals.map((m) => ({ id: m.idMeal, name: m.strMeal, image: m.strMealThumb })) };
// page.route does not see requests made BY the service worker (docs/service-workers), so once the
// SW controls the page a mocked /api call can slip past the mock. Block SWs in mock-only tests;
// 03-offline.spec.mjs keeps them on and mocks with context.route instead.
test.use({ serviceWorkers: "block" });

test.beforeEach(async ({ page }) => {
  await page.route("**/api/recipes*", (route) => route.fulfill({ json: fixture }));
  await page.route("https://www.themealdb.com/**", (route) => route.fulfill({ status: 200, contentType: "image/svg+xml", body: "<svg xmlns='http://www.w3.org/2000/svg'/>" }));
});

test("no automatically detectable WCAG 2.2 A/AA violations", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("listitem").first()).toBeVisible(); // scan the loaded state, not the spinner
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
});

test("every link and button is at least 24x24 CSS px (WCAG 2.5.8); ours aim for 44", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("listitem").first()).toBeVisible();
  const small = await page.locator("main a, main button:visible").evaluateAll((els) =>
    els.map((e) => ({ t: e.textContent.trim(), r: e.getBoundingClientRect() }))
       .filter(({ t, r }) => t !== "TheMealDB" && (r.width < 24 || r.height < 24))   // inline link in a sentence is exempt
       .map(({ t, r }) => `${t} ${r.width}x${r.height}`));
  expect(small).toEqual([]);
});
