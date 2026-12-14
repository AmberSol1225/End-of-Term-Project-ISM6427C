# Worked examples: TheMealDB

All examples run offline against real responses recorded in `fixtures/` (see `fixtures/README.md`). Each one ends with assertions, so a clean run proves it. Node 22, no dependencies.

```bash
node knowledge/mealdb-api-expert/examples/01-recipe-finder.mjs
node knowledge/mealdb-api-expert/examples/02-whats-in-my-fridge.mjs
node knowledge/mealdb-api-expert/examples/03-meal-planner.mjs
```

| File | Shows what good looks like |
|---|---|
| `mealdb.mjs` | Client with an injectable `fetch`, `encodeURIComponent`/`URLSearchParams` for user input, `{"meals":null}` → `[]`, and the 1..20 ingredient/measure pairing that trims, skips empty slots and keeps blank measures. |
| `01-recipe-finder.mjs` | Dish name → search → **lookup** → normalised card with page link and attribution. An unknown dish returns `no-recipe` instead of a made-up recipe. |
| `02-whats-in-my-fridge.mjs` | Free-key pattern: filter by one ingredient, look up every candidate, compare full lists, and separate EXACT matches from ones that need more items. |
| `03-meal-planner.mjs` | Plan with variety across areas and a merged shopping list that shows free-text measures side by side instead of adding them. |

Verified output (2026-12-14):
```
Spicy Arrabiata Penne (Vegetarian, Italian) -> https://www.themealdb.com/meal/52771
  - 1 tin chopped tomatoes            (trailing space in the API's measure is trimmed)
{ status: 'no-recipe', dishName: 'Pastelito de guayaba' }
OK 01-recipe-finder
EXACT  Chicken Couscous
NEEDS  Katsu Chicken curry — missing: plain flour, egg, breadcrumb, ...
OK 02-whats-in-my-fridge
olive oil: 1 tbsp (Chicken Couscous) + 1/4 cup (Spicy Arrabiata Penne)
26 distinct ingredients for 3 meals
OK 03-meal-planner
```
