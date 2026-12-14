// Service worker + offline (docs/service-workers, docs/emulation#offline). Chromium only.
import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
// Our function's contract is {meals:[{id,name,image}]} (knowledge/software-architect ADR 0005), so the
// recorded TheMealDB response is normalised the same way the function would before it is served.
const raw = JSON.parse(readFileSync(new URL("../fixtures/filter-chicken_breast.json", import.meta.url), "utf8"));
const fixture = { meals: raw.meals.map((m) => ({ id: m.idMeal, name: m.strMeal, image: m.strMealThumb })) };

test("after one online visit, the shell and last recipes work offline", async ({ page, context }) => {
  // context.route also sees requests made by the service worker itself (docs/service-workers).
  await context.route("**/api/recipes*", (route) => route.fulfill({ json: fixture }));
  await context.route("https://www.themealdb.com/**", (route) => route.abort());
  await page.goto("/");
  await expect(page.getByRole("listitem")).toHaveCount(fixture.meals.length);

  // Wait for activation, implementation-agnostic snippet from the Playwright docs.
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    if (reg?.active?.state === "activated" && navigator.serviceWorker.controller) return;
    await new Promise((r) => navigator.serviceWorker.addEventListener("controllerchange", r));
  });
  await page.reload();                               // populate api-v1 through the now-controlling SW
  await expect(page.getByRole("listitem")).toHaveCount(fixture.meals.length);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Chicken recipes" })).toBeVisible();
  await expect(page.getByText("You're offline. Showing saved data.")).toBeVisible();
  await expect(page.getByRole("listitem")).toHaveCount(fixture.meals.length);
  await context.setOffline(false);
});
