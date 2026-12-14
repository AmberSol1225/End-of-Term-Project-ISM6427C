# Meal record fields and pairing rules

Sources: https://www.themealdb.com/AGENTS.md and https://www.themealdb.com/SKILL.md (read 2026-12-14); observed responses in `../examples/fixtures/`.

## Fields (inside the top-level `meals` array)
| Field | Meaning |
|---|---|
| `idMeal` | stable meal identifier (string) |
| `strMeal` | display name |
| `strCategory` | category, e.g. Chicken, Seafood, Vegetarian |
| `strArea` | cuisine/area, e.g. Cuban, Jamaican (may be `null`) |
| `strInstructions` | steps; lines separated by `\r\n` |
| `strMealThumb` | primary image URL |
| `strYoutube` | optional video URL |
| `strSource` | optional original recipe URL |
| `strIngredient1..20` / `strMeasure1..20` | ordered slots, paired by number |
| `strTags`, `strCreativeCommonsConfirmed` | optional, may be absent |
| `strCountry`, `strMealAlternate` | seen in responses 2026-12-14, not documented: optional |

## Pairing (quoted from SKILL.md)
"Pair `strIngredientN` with `strMeasureN` for `N` from 1 through 20. Preserve order, trim whitespace, and omit null or empty ingredient slots. Retain an ingredient when its measure is blank."

## Filter vs lookup
AGENTS.md: "Filter responses contain summaries; lookup responses contain the full ingredients, measures, and instructions." Always call `lookup.php?i={idMeal}` before showing a recipe.

## Empty results
"Searches and lookups can return an empty or no-data result. Treat that as "not found" and try a corrected or broader query; do not fabricate a recipe." Observed: `{"meals":null}` with HTTP 200.

## Do not invent
"Preserve the recipe's stated measures and instructions. Do not invent missing quantities or silently substitute ingredients."
