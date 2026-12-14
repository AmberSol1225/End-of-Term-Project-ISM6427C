---
name: recipe-scoring
description: The three separate scores this app shows (signature-dish rank, match score, recipe completeness), with formulas, thresholds and honest user-facing labels. Use when computing, displaying, testing or wording any score, rank or "top" label.
---

# Recipe scoring

Background: `docs/01-use-case-and-scoring.md` §1.4. **TheMealDB has no ratings.** Never call any of these a "rating" or "stars".

## 1. Signature-dish rank (restaurant layer)
- Comes only from `data/restaurants.json` (`dishes[].rank`, curated by restaurant-data-curator).
- UI label: "Signature dish #1". Do not say "top rated" unless a real rating source is added later.

## 2. Match score (0–1): how close the TheMealDB recipe is to the restaurant's dish
```
match = 0.50 * nameSimilarity(dishName, strMeal)
      + 0.20 * (strArea matches the restaurant cuisine ? 1 : 0)
      + 0.15 * (strCategory matches the dish type ? 1 : 0)
      + 0.15 * jaccard(keyIngredients, mealIngredients)
```
- `nameSimilarity`: token-set similarity after lower-casing, stripping accents and removing stop words (the, with, house, style, de, la, el).
- Labels: **≥ 0.75 "Close match"**, **0.50–0.74 "Similar dish"**, **< 0.50 → show "No home recipe yet"** (never show a poor match).
- Matching runs offline (script or curator task); the chosen `idMeal` and `match` value are stored in `restaurants.json`.

## 3. Recipe completeness (0–100), computed from TheMealDB fields only
| Signal | Points |
|---|---|
| Ingredient count: 5 per non-empty ingredient, max 25 | 25 |
| Every listed ingredient has a non-blank measure | 15 |
| `strInstructions` length: linear to 400 characters | 25 |
| Steps detectable (line breaks or "STEP n") | 10 |
| Has `strMealThumb` | 10 |
| Has `strYoutube` | 10 |
| Has `strSource` | 5 |
- UI label: "Recipe completeness: 85/100" with a short explanation in a disclosure ("based on how complete the recipe's ingredients, steps and media are").
- Implemented once in `netlify/lib/scoring.ts`, pure functions, 100% unit-tested.

## Why "completeness", not "quality"
Research (Trattner et al., EPJ Data Science 2018; Food.com rating-prediction projects) uses ingredient count, instruction length and images as features, but they predict star ratings only weakly. So we describe them honestly.
