# Images, attribution and responsible use

Sources: https://www.themealdb.com/api.php, https://www.themealdb.com/AGENTS.md, https://www.themealdb.com/SKILL.md (read 2026-12-14). Terms: https://www.themealdb.com/terms_of_use.php

## Images
- Use the `strMealThumb` URL from the API. Append `/small` (200×200), `/medium` (350×350) or `/large` (500×500).
- Ingredient images: `https://www.themealdb.com/images/ingredients/{URL_ENCODED_NAME}.png`, with `/small`, `/medium`, `/large` variants (AGENTS.md). The api.php page also shows the older `lime-small.png` form.
- In our UI: list cards use `/small`, the recipe hero uses `/large` with `srcset`.

## Attribution
- Link the meal name to `https://www.themealdb.com/meal/{idMeal}`.
- Suggested credit: `Recipe data and imagery: TheMealDB (https://www.themealdb.com/)`.
- "Preserve source, copyright, attribution, and licensing metadata when present." Show `strSource` as "Original recipe" when present.

## Responsible use
- "Do not claim a recipe meets dietary, religious, medical, or allergy requirements solely because of its name, category, area, or tags." (Note: Arrabiata is in category `Vegetarian` but tagged `Pasta,Curry`. Tags are not reliable labels.)
- TheMealDB "is a recipe resource, not an allergen certification service".
- Do not infer cooking temperatures or storage limits that the recipe does not state.
- "Use official API endpoints; do not scrape the website." "Do not resell the API."
