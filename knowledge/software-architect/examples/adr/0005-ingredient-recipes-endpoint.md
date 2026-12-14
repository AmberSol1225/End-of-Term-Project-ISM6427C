# 0005. Ingredient recipe endpoint for "What's in my fridge"

## Status
proposed (example ADR in the software-architect's knowledge folder; it is not yet in `docs/adr/`)

## Context
The fridge screen lets a cook enter ingredients they already have and see recipes that use them. TheMealDB's free filter endpoint, `filter.php?i=`, takes one main ingredient and returns only `idMeal`, `strMeal` and `strMealThumb`. When nothing matches, it returns `"meals": null`. Our browser may call only `/api/*` (D1), and none of the accepted routes takes an ingredient. `/api/search?q=` searches meal names, not ingredients. The front end and the QA examples already need a stable shape for this list, and the existing `/api/search` summaries (`{id, name, image}`) are a shape the UI already renders. TheMealDB's multi-ingredient filter is listed for supporters only, so we can't rely on it on the free key (themealdb-api skill).

## Decision
We will add `GET /api/recipes?i=<ingredient>`, a Netlify Function with no auth and a rate limit that matches the other public routes. It calls `filter.php?i=` server-side with the ingredient lower-cased and spaces replaced by underscores. It returns `{"meals": [{"id", "name", "image"}]}`, the same summary shape as `/api/search`, and turns TheMealDB's `null` into an empty array. A missing or over-long `i` (more than 60 characters) returns 400 with `{"error": "Enter an ingredient.", "code": "bad_ingredient"}`. An upstream failure returns 502 with `{"error": "TheMealDB isn't responding. Try again in a minute.", "code": "upstream_unavailable"}`. This route returns candidates for one anchor ingredient only. Ranking against everything the cook has follows the mealdb-api-expert's fridge example: look up each candidate's full ingredient list through `/api/meal/:id` and sort by the number of missing ingredients.

## Consequences
The fridge screen, the service worker's stale-while-revalidate rule and the QA tests share one documented shape. The browser never handles TheMealDB's `null`. One search is one upstream call, but the follow-up lookups can add up to eight more (the example's default cap is 8 candidates). So the functions cache results in the `mealdb-cache` Blobs store and keep the rate limit. Summaries carry no ingredients, so the screen must call `/api/meal/:id` before it shows a recipe, as it does today. If we later get a supporter key, the multi-ingredient filter could replace the fan-out without changing this contract. The contract file, the architecture skill's table and the tests must all be updated when this is accepted.
