// Mock /api/* with page.route (docs/mock). Covers success, error + retry, empty, and XSS-safe rendering.
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

// Our function's contract is {meals:[{id,name,image}]} (knowledge/software-architect ADR 0005), so the
// recorded TheMealDB response is normalised the same way the function would before it is served.
const raw = JSON.parse(readFileSync(new URL("../fixtures/filter-chicken_breast.json", import.meta.url), "utf8"));
const fixture = { meals: raw.meals.map((m) => ({ id: m.idMeal, name: m.strMeal, image: m.strMealThumb })) };
// page.route does not see requests made BY the service worker (docs/service-workers), so once the
// SW controls the page a mocked /api call can slip past the mock. Block SWs in mock-only tests;
// 03-offline.spec.mjs keeps them on and mocks with context.route instead.
test.use({ serviceWorkers: "block" });

test("renders recipes from a recorded TheMealDB fixture and credits TheMealDB", async ({ page }) => {
  await page.route("**/api/recipes*", (route) => route.fulfill({ json: fixture }));
  await page.goto("/");
  await expect(page.getByRole("status").filter({ hasText: "recipes" })).toHaveText(`${fixture.meals.length} recipes`);
  await expect(page.getByRole("listitem")).toHaveCount(fixture.meals.length);
  await expect(page.getByRole("link", { name: fixture.meals[0].name })).toBeVisible();
  await expect(page.getByRole("link", { name: "TheMealDB" })).toHaveAttribute("href", "https://www.themealdb.com/");
});

test("shows a friendly error, then recovers on Retry", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/recipes*", (route) =>
    ++calls === 1 ? route.fulfill({ status: 502, json: { error: "upstream" } }) : route.fulfill({ json: fixture }));
  await page.goto("/");
  await expect(page.getByText("TheMealDB isn't responding. Try again in a minute.")).toBeVisible();
  await expect(page.getByText("502")).toHaveCount(0);                 // no status codes in copy
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByRole("listitem")).toHaveCount(fixture.meals.length);
  expect(calls).toBe(2);
});

test("an empty result ({meals: []}) shows the empty state", async ({ page }) => {
  await page.route("**/api/recipes*", (route) => route.fulfill({ json: { meals: [] } }));
  await page.goto("/");
  await expect(page.getByText("No recipes found.")).toBeVisible();
});

test("a hostile meal name is rendered as text, never as HTML", async ({ page }) => {
  const evil = { meals: [{ id: "1", name: '<img src=x onerror="window.pwned=1">Soup', image: "https://www.themealdb.com/images/media/meals/x.jpg" }] };
  await page.route("**/api/recipes*", (route) => route.fulfill({ json: evil }));
  await page.route("https://www.themealdb.com/**", (route) => route.abort()); // no real image fetches
  await page.goto("/");
  await expect(page.getByRole("link", { name: '<img src=x onerror="window.pwned=1">Soup' })).toBeVisible();
  expect(await page.evaluate(() => window.pwned)).toBeUndefined();
});
