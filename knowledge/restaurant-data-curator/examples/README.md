# restaurant-data-curator examples

All examples run offline with Node 22 and no dependencies:

```bash
cd knowledge/restaurant-data-curator/examples
node 01-validate-check.mjs
node 02-cuisine-to-area.mjs
node 03-jsonld-from-entry.mjs
node validate-restaurants.mjs sample-restaurants.json fixtures/list-areas.json
```

| File | Shows |
|---|---|
| `validate-restaurants.mjs` | The validator for `data/restaurants.json`: closed objects, required keys, the South Florida bounding box, https sources, a banned-source list, stale-source and future-date checks, ranks 1..n, the `match < 0.5 ⇒ idMeal null` rule, and BCP 47 `nameLang`. |
| `sample-restaurants.json` | Good data. **The restaurants are fictional** and their sources are example.com. The idMeal values are real (from `fixtures/`). |
| `01-validate-check.mjs` | The sample passes, and 14 single-rule mutations are each caught. |
| `02-cuisine-to-area.mjs` | Cuisine → TheMealDB area in two steps (listed **and** has meals). It handles `meals: null` and the case where the check itself fails. |
| `03-jsonld-from-entry.mjs` | Restaurant → schema.org JSON-LD (Menu → MenuSection → MenuItem), embedded safely so it can't break out of `<script>`. |
| `fixtures/` | Responses captured from TheMealDB on 2026-12-14. The areas and Jamaican files are marked subsets; Cuban and Haitian are exact. |

## Verified output (2026-12-14)
```
sample-restaurants.json: valid
caught: dish with no source -> ...needs at least one source (no source, no entry)
... (14 cases)
OK 01-validate-check (14 bad cases caught)
Jamaican -> Jamaican (7 meals in fixture)
Cuban -> null ("Cuban" is listed but has 0 meals)
Haitian -> null ("Haitian" is listed but has 0 meals)
Caribbean -> null (no single TheMealDB area for this cuisine)
Puerto Rican -> null (could not check meals for "Puerto Rican"; leave unmatched and retry later)
OK 02-cuisine-to-area
hostile name stays inside the script tag
OK 03-jsonld-from-entry
```

## Lessons the checks caught
- The first JSON-LD draft put `inLanguage` on MenuItem. schema.org MenuItem has no such property, so it was removed. `lang` belongs on the HTML instead.
- The first area mapper reported "0 meals" when it simply had no data. It now reports "could not check" and never guesses.

## Unverified
- The generated JSON-LD was not run through https://validator.schema.org/ (no network access to it from here).
- Area meal counts change as TheMealDB adds recipes. Re-fetch before relying on "Cuban has 0 meals".
