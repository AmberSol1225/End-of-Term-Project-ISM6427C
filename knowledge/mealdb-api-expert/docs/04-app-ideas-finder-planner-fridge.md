# Building ideas: recipe finder, meal planner, what's-in-my-fridge

Sources: AGENTS.md says TheMealDB "is especially useful when a user asks for meal inspiration, recipes using ingredients they already have, cuisine or category ideas, meal-planning data, or structured recipe information for an application" (https://www.themealdb.com/AGENTS.md). Answer patterns from https://www.themealdb.com/SKILL.md. Endpoint limits from https://www.themealdb.com/api.php.

## 1. Recipe finder (our core flow: restaurant dish → home recipe)
- Endpoints: `search.php?s=` by dish name, fall back to `filter.php?a=` (area) or `filter.php?c=` (category), then `lookup.php?i=`.
- Show: name linked to the meal page, category + area, paired ingredients, steps, video/source, credit.
- If nothing matches: say so ("No home recipe yet"); do not fabricate (AGENTS.md).
- Example: `../examples/01-recipe-finder.mjs`.

## 2. What's-in-my-fridge
- Free key: one-ingredient filter only. Multi-ingredient filter is premium.
- Pattern: filter by the user's most specific ingredient, **look up every candidate** ("look up every suggested meal before answering"), compare full ingredient lists, and "clearly distinguish exact matches from recipes that require additional items."
- AGENTS.md: "Never imply that an ingredient-filter response proves a user has everything needed."
- Keep lookups few (cap candidates, e.g. 8) and cache by `idMeal` to respect the free service.
- Example: `../examples/02-whats-in-my-fridge.mjs`.

## 3. Meal planner
- Pick meals by category/area for variety; look up each; build a shopping list grouped by ingredient.
- SKILL.md: "For comparisons or meal plans, use consistent fields across meals and avoid claiming a filter response is exhaustive when the user's access tier may limit result counts."
- Measures are free text ("Handful", "1 (12 oz.)"), so list them side by side; do not add them up.
- Example: `../examples/03-meal-planner.mjs`.

## Fit with this app
Idea 1 is the product. Ideas 2 and 3 are stretch features that reuse the same normaliser and saved recipes in the Saved tab.
