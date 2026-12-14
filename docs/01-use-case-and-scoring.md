# 1. Use case, data sources and how to score a dish

> Research brief for the agent team. Read on 2026-12-14. Sources are at the end; each claim that came from a page is tied to it.

## 1.1 The product in one paragraph

A phone-first web app (installable PWA) for South Florida diners: the user picks a local restaurant, sees that restaurant's best-known dishes, and for each dish gets a **home-cook version**: photo, ingredient list with measures, step-by-step instructions and, where there is one, a video. Recipe data comes from the free TheMealDB API. An **Agent Console** (see `04-agent-console-and-security.md`) lets the team chat with its Claude agents and approve code changes from inside the deployed app.

## 1.2 The big gap: TheMealDB has no restaurants and no ratings

This is the most important finding. The agents should design around it from day one.

| What the idea needs | What TheMealDB has |
|---|---|
| South Florida restaurants | **Nothing.** TheMealDB is a recipe database, not a places database. |
| "Top rated" dishes per restaurant | **No rating, review, popularity or vote fields at all.** A meal record has id, name, category, area (cuisine), instructions, image, YouTube link, source link, tags, 20 ingredient/measure slots and a Creative Commons flag. |
| Recipes with ingredients, steps, photos, videos | **Yes.** That is exactly what it is for. |

So the app has **two data layers**:

1. **Restaurant → dish layer** (where "top rated" lives). It has to come from somewhere other than TheMealDB.
2. **Dish → recipe layer** (TheMealDB). We match each restaurant dish to the closest TheMealDB meal and show that as the "make it yourself" version.

### Options for the restaurant → dish layer

| Option | Gives "top dishes"? | Cost / terms | Recommendation |
|---|---|---|---|
| **A. Curated JSON in the repo** (`data/restaurants.json`): 10–30 South Florida restaurants, 3–5 signature dishes each, every entry with a source URL (menu page, local press "best of" list) and a "last checked" date | Yes, editorially | Free; we own it; agents can propose edits through the Agent Console | **Use for the MVP and the class demo.** |
| B. Google Places API (New): Place Details | Restaurant rating (1.0–5.0) and `userRatingCount`, plus **up to 5 reviews**; no per-dish ratings | Paid per request. `rating`/`userRatingCount` bill at the "Place Details Enterprise" SKU; `reviews` at "Enterprise + Atmosphere". Needs an API key, so the call must go through a Netlify Function. Google's terms limit caching of Places content. | Optional later: rank *restaurants*, not dishes. |
| C. Yelp Places (Fusion) API | Restaurant rating, review count, review excerpts (3–7 per business, first 160 characters) | Plans start at **$229/month**; the 30-day trial is for evaluation; business email required | Not worth it for this project. |
| D. Scraping Yelp/Google/TripAdvisor pages | — | Against their terms | **Do not do this.** |

Mining "top dishes" from review text (option B/C plus an LLM) is possible, but with at most 5–7 short reviews per restaurant it is statistically weak. For the demo, it is better to say so plainly and show the curated dishes as "signature dishes" rather than "top rated".

**Wording and trademark note:** show restaurant names as plain text with a link to the restaurant's own site. Do not use their logos or menu photos, and label recipes "inspired by / home-cook version", not "the restaurant's recipe". TheMealDB recipes are generic recipes, not the restaurant's own.

## 1.3 TheMealDB API facts the agents need

From the official API page and its `AGENTS.md` (both read 2026-12-14):

- **Base URL:** `https://www.themealdb.com/api/json/v1/{API_KEY}/`. The test key `1` may be used "during development of your app or for educational use". The site says you "must become a supporter if releasing publicly on an appstore", and `AGENTS.md` says production services "should obtain the appropriate production or Premium access". A class project is educational use. If the app is ever listed in a store or run as a real service, budget for the supporter key. **Keep the key in a Netlify environment variable, never hard-coded in the client.** Then swapping in a premium key later is a config change.
- **Free (v1) endpoints:**
  - `search.php?s={name}`: search by meal name
  - `search.php?f={letter}`: list by first letter
  - `lookup.php?i={idMeal}`: full meal details
  - `random.php`: one random meal
  - `categories.php`, `list.php?c=list`, `list.php?a=list`, `list.php?i=list`: categories, areas (cuisines), ingredients
  - `filter.php?i={ingredient}`, `filter.php?c={category}`, `filter.php?a={area}`: filters (return **summaries only**: id, name, thumbnail)
- **Premium only (v2):** multi-ingredient filter, 10 random meals, latest meals, and listing beyond 100 items.
- **Workflow rule from `AGENTS.md`:** search/filter to find candidates, then **always call `lookup.php?i=` before showing a recipe**, because filter responses lack ingredients and instructions.
- **Building the ingredient list:** pair `strIngredientN` with `strMeasureN` for N = 1..20, keep the order, trim whitespace, skip null/empty ingredient slots. A measure can be blank while its ingredient exists.
- **Empty results:** `meals` can be `null` or empty. Treat that as "not found", and never invent a recipe or quantities.
- **Images:** append `/small` (200×200), `/medium` (350×350) or `/large` (500×500) to `strMealThumb`. Ingredient images: `https://www.themealdb.com/images/ingredients/{Name}.png` (with `/small`, `/medium`, `/large` variants per `AGENTS.md`; the API page also shows `-small.png` style names). URL-encode names.
- **Attribution (required by their guidance):** show "Recipe data and imagery: TheMealDB (https://www.themealdb.com/)" and link each meal to `https://www.themealdb.com/meal/{idMeal}`.
- **Safety wording:** do not claim a recipe is allergen-free, halal, kosher, gluten-free etc. from its name, category or tags; do not invent cooking temperatures or storage times.
- **Spaces in filter values** may be written as underscores (`chicken_breast`).
- The directory the user found it in (mcp-api.netlify.app, "Vibe Coding API Directory") lists 4,142 APIs, 92 of them in "Food & Health". It advises that APIs marked *No key* are safe to call from the browser, and that keyed APIs belong in a server function.

## 1.4 Scoring: three different scores, kept separate

"Score" can mean three different things here. Mixing them up would mislead users, so the app should compute and label them separately.

### Score 1: Restaurant dish rank ("signature" / "top")

Comes only from the restaurant layer (curated `rank` field, or Google rating for the *restaurant*). TheMealDB cannot provide it.

### Score 2: Match score (how close is the TheMealDB recipe to the restaurant's dish?)

Computed by us when linking a restaurant dish to a TheMealDB meal. Suggested formula (0–1):

```
match = 0.50 * nameSimilarity(dishName, strMeal)        // token-set similarity after lower-casing, removing stop words ("the", "with", "house")
      + 0.20 * (strArea matches the restaurant cuisine ? 1 : 0)
      + 0.15 * (strCategory matches the dish type ? 1 : 0)   // e.g. Seafood, Dessert, Chicken
      + 0.15 * ingredientOverlap(keyIngredients, meal ingredients)  // Jaccard on normalised names
```

- Candidate search: `search.php?s=` with the dish name and then with its key nouns. Fall back to `filter.php?i=` on the main ingredient and `filter.php?a=` on the cuisine, then `lookup.php` on the top 5 candidates.
- Show a label, not just a number: **≥ 0.75 "Close match"**, **0.5–0.75 "Similar dish"**, **< 0.5 "No good match"** (then show "no home recipe yet" instead of a wrong one).
- Map South Florida cuisines to TheMealDB areas by fetching `list.php?a=list` at build time. Do not hard-code assumptions about which areas exist (for example whether "Cuban" is an area must be checked against the live list; Caribbean dishes may sit under other areas or none).
- Store the final `idMeal` for each curated dish in `restaurants.json`, so matching runs once, offline, and a human (or an agent proposal) can correct it.

#### Cuisine → TheMealDB area (mealdb-api-expert and restaurant-data-curator, 2026-12-14)

**Live check: not possible in this session.** `www.themealdb.com` was blocked by the network proxy (shell: `CONNECT tunnel failed, response 403`; web fetch: host not resolvable), so `list.php?a=list` was **not** re-fetched today. The table uses the responses captured earlier on 2026-12-14: the fixtures in `knowledge/restaurant-data-curator/examples/fixtures/` (`list-areas.json` is a subset of the live list, plus `filter-area-Cuban.json`, `filter-area-Haitian.json` and `filter-area-Jamaican.json`) and the area list in `knowledge/mealdb-api-expert/docs/01-v1-endpoints-and-keys.md`. Re-run both checks live before `data/restaurants.json` is built.

Rule (`restaurant-data-curation` skill, `knowledge/restaurant-data-curator/examples/02-cuisine-to-area.mjs`): set `area` only when the name is in `list.php?a=list` **and** `filter.php?a=<area>` returns at least one meal. Otherwise set `area: null` and match dishes by name and ingredients.

| Restaurant cuisine | TheMealDB `strArea` | In area list (captured) | Meals from `filter.php?a=` (captured) | Use as `area` |
|---|---|---|---|---|
| Jamaican | `Jamaican` | yes | 27 | **yes** |
| Cuban | `Cuban` | yes | 0 (`"meals": null`) | **no** → `null` |
| Haitian | `Haitian` | yes | 0 (`"meals": null`) | **no** → `null` |
| Dominican | `Dominican` | yes, but listed **twice** (Dominica and Dominican Republic) | not checked | not yet: unverified, and the name alone cannot say which country |
| Puerto Rican, Colombian, Venezuelan, Peruvian, Nicaraguan, Bahamian, Trinidadian, Mexican, Spanish, American | same spelling | yes | not checked | not yet: unverified until a live filter returns meals |
| Salvadoran, Honduran, Guatemalan | same spelling | yes per the mealdb-api-expert note; not in the curator's subset fixture | not checked | not yet: unverified |
| Caribbean, Floribbean, Nuevo Latino, Latin fusion | none | no single area | — | `null` by rule |

Sources: https://www.themealdb.com/api/json/v1/1/list.php?a=list and https://www.themealdb.com/api/json/v1/1/filter.php?a=Cuban (also `Haitian`, `Jamaican`), captured 2026-12-14 as fixtures in `knowledge/restaurant-data-curator/examples/fixtures/`; not re-fetched in the follow-up.

Effect on the match score: when `area` is `null`, the area term above scores 0, so a Cuban or Haitian dish can reach at most 0.80. "Close match" (≥ 0.75) still needs strong name, category and ingredient agreement, which is the honest result for cuisines TheMealDB barely covers. Dishes with no candidate get `idMeal: null` and the "No home recipe yet" label.

### Score 3: Recipe completeness ("how cookable is this recipe page?")

Computed only from TheMealDB fields. **Label it "Recipe completeness", never "rating".** Suggested 0–100:

| Signal (field) | Points | Why |
|---|---|---|
| Ingredient count (non-empty `strIngredientN`) | up to 25 (5 per ingredient up to 5) | A real recipe has several ingredients |
| Every listed ingredient has a non-blank `strMeasureN` | 15 | Missing quantities make it hard to cook |
| Instructions length (`strInstructions`) | up to 25 (≥ 400 characters = full) | Very short instructions are usually incomplete |
| Instruction steps detectable (line breaks or "STEP n") | 10 | Easier to follow on a phone |
| Has image (`strMealThumb`) | 10 | |
| Has video (`strYoutube` non-empty) | 10 | |
| Has original source (`strSource` non-empty) | 5 | Traceable |

Optional tie-breakers: `strTags` present; `strCreativeCommonsConfirmed` set (relevant if we ever redistribute images).

**Evidence that these signals matter:** academic work on online recipe popularity uses the same kinds of features: number of ingredients, instruction length in characters/words/sentences, readability, and the presence of images (Trattner et al., *EPJ Data Science* 2018). Student projects predicting Food.com ratings from `n_ingredients`, `n_steps` and `minutes` found these features **only weakly related to star ratings**. That is why we call our number "completeness", not "quality" or "rating".

## 1.5 User stories for the MVP

1. As a diner, I pick a restaurant (searchable list, optionally sorted "near me", see architecture doc on `context.geo`) and see its signature dishes.
2. I open a dish and see the home-cook recipe: photo, ingredients with measures (checkboxes), numbered steps, video link, "Recipe completeness" and "Match" labels, TheMealDB attribution.
3. I can save recipes for offline use in the kitchen (service worker cache).
4. I can install the app to my home screen (iPhone and Android).
5. (Team only) I can open the Agent Console, chat with an agent and approve its proposed changes.

## Sources

Read in full (via Firecrawl, 2026-12-14):
- TheMealDB, *Free Recipe API*: https://www.themealdb.com/api.php
- TheMealDB, *TheMealDB for AI Agents* (`AGENTS.md`): https://www.themealdb.com/AGENTS.md
- Vibe Coding API Directory: https://mcp-api.netlify.app/

Search excerpts (read the excerpt, not the full page):
- Google, *Place Details (New)*: https://developers.google.com/maps/documentation/places/web-service/place-details
- Google, *Place Data Fields (New)*: https://developers.google.com/maps/documentation/places/web-service/data-fields
- Yelp, *Getting Started with the Yelp Places API*: https://docs.developer.yelp.com/docs/places-intro
- Yelp, *Places API pricing*: https://business.yelp.com/data/products/places-api/
- Trattner, Moesslang, Elsweiler, *On the predictability of the popularity of online recipes*, EPJ Data Science (2018): https://link.springer.com/article/10.1140/epjds/s13688-018-0149-5
- *Predicting Recipe Ratings* (Food.com data, student project): https://mamingqian.github.io/food_rating_prediction/
- Hensley, *CS 229: Recipe Rating Prediction*, Stanford (2019): https://cs229.stanford.edu/proj2019aut/data/assignment_308832_raw/26626258.pdf
- *Computational Recipe Intelligence: A Survey*, Electronics (MDPI): https://www.mdpi.com/2079-9292/15/15/3281

Still to check before building: TheMealDB terms of use (https://www.themealdb.com/terms_of_use.php) and the Google Maps Platform caching terms, if option B is used.
