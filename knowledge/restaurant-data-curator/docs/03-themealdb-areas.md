# TheMealDB areas: what the API really returns

Sources (fetched 2026-12-14; fixtures are in `examples/fixtures/`):
- https://www.themealdb.com/api/json/v1/1/list.php?a=list
- https://www.themealdb.com/api/json/v1/1/filter.php?a=Jamaican
- https://www.themealdb.com/api/json/v1/1/filter.php?a=Cuban
- https://www.themealdb.com/api/json/v1/1/filter.php?a=Haitian
- API overview: https://www.themealdb.com/api.php

## Facts observed
- `list.php?a=list` returns about 200 entries shaped like `{"strArea":"Jamaican","strCountry":"Jamaica"}`. The `strCountry` field is newer than many tutorials, so don't rely on older blog posts.
- Area names are **not unique**. `"Dominican"` appears twice (Dominica and the Dominican Republic). `"Congolese"` and `"Channel Islander"` also repeat. De-duplicate with a Set.
- Areas relevant to South Florida that are in the list: American, Bahamian, Colombian, **Cuban**, Dominican, **Haitian**, Jamaican, Mexican, Nicaraguan, Peruvian, Puerto Rican, Spanish, Trinidadian, Venezuelan.
- **Being listed does not mean an area has meals.** `filter.php?a=Cuban` and `filter.php?a=Haitian` both returned `{"meals":null}` on 2026-12-14. So the map from Cuban cuisine to the Cuban area gives zero recipes today. Ropa vieja and lechón need ingredient-based matching (see the `recipe-scoring` skill), or `idMeal: null` with "No home recipe yet".
- `filter.php?a=Jamaican` returned 27 meals. Among them: Jerk chicken with rice & peas (52937), Saltfish and Ackee (52936), Oxtail with broad beans (52943), Brown Stew Chicken (52940), Escovitch Fish (52944) and Jamaican Beef Patties (52938).
- An empty result is `"meals": null`, not `[]`. Normalise with `?? []`.
- Filter results carry only name, thumbnail and id. Call `lookup.php?i=<id>` before showing a recipe (see the mealdb-api-expert knowledge).

## Rule
Map cuisine to area in two steps. First check the area list, then check that filtering by the area returns at least one meal. Otherwise set `area: null`. `examples/02-cuisine-to-area.mjs` does exactly this.
