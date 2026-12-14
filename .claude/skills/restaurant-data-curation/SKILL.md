---
name: restaurant-data-curation
description: How to research, source and maintain data/restaurants.json (South Florida restaurants, their signature dishes and each dish's TheMealDB match). Use when adding or editing restaurants or dishes, checking sources, or mapping cuisines to TheMealDB areas.
---

# Restaurant data curation

Background: `docs/01-use-case-and-scoring.md` §1.2. TheMealDB has no restaurants, so this file is the product's core content.

## Schema (`data/restaurants.json`)
```json
{
  "version": 1,
  "updated": "2026-12-14",
  "restaurants": [
    {
      "slug": "example-cafe-miami",
      "name": "Example Café",
      "city": "Miami",
      "county": "Miami-Dade",
      "cuisine": "Cuban",
      "website": "https://example.com",
      "lat": 25.77, "lng": -80.19,
      "sources": [{ "url": "https://example.com/menu", "checked": "2026-12-14" }],
      "dishes": [
        { "name": "Ropa Vieja", "nameLang": "es", "rank": 1, "type": "Beef",
          "keyIngredients": ["beef", "peppers", "onion", "tomato"],
          "idMeal": "52xxx", "match": 0.81,
          "sources": [{ "url": "https://...", "checked": "2026-12-14" }] }
      ]
    }
  ]
}
```

## Rules
1. **Every restaurant and every dish has at least one source URL** (the restaurant's own menu, or a reputable local "best of" article) and a `checked` date. No source, no entry.
2. **Never scrape** Yelp, Google Maps, TripAdvisor or delivery apps; their terms forbid it. Reading a page to choose dishes by hand is fine; bulk copying is not.
3. Scope: Miami-Dade, Broward, Palm Beach counties. Aim for 10–30 restaurants, 3–5 dishes each, a mix of cuisines and price points.
4. Cuisine → TheMealDB area: fetch `list.php?a=list` and map to an existing area or leave `area` unmatched. Never assume an area exists.
5. Match each dish with the `recipe-scoring` formula. If `match < 0.5`, set `idMeal: null` (the UI shows "No home recipe yet").
6. Mark Spanish (or Haitian Creole, etc.) dish names with `nameLang` so the UI can set `lang` for screen readers.
7. Re-check sources every 3 months; closed restaurants are removed, not left stale.
8. The file is in the Agent Console allow-list, so proposals from the console may edit it. Keep it valid JSON and run the schema test.

## Wording
Use the restaurant name as plain text plus a link to its site. No logos or menu photos. Recipes are "home-cook versions inspired by" the dish (see `attribution-and-licensing`).
