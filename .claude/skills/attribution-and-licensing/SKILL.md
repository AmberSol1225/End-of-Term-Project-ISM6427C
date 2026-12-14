---
name: attribution-and-licensing
description: Attribution, trademark and licensing rules for recipe data, restaurant names, images and Apple-style design assets. Use when writing UI copy, choosing images, icons or fonts, or adding any third-party content.
---

# Attribution and licensing

## TheMealDB
- Show on every recipe view: "Recipe data and imagery: TheMealDB (https://www.themealdb.com/)", and link the meal name to `https://www.themealdb.com/meal/{idMeal}`.
- Keep `strSource` links and the `strCreativeCommonsConfirmed` flag; do not redistribute images outside the app.
- Test key `1` = development/educational use; app-store release = supporter key (see `themealdb-api`).

## Restaurants
- Names as plain text plus a link to their own website. **No logos, no menu photos, no implied endorsement.**
- Recipes are labelled "Home-cook version inspired by [dish] at [restaurant]". Never "the restaurant's recipe".
- Footer disclaimer: "Not affiliated with the restaurants listed."

## Apple-style design (Sable/Wren)
- "Apple-style" means following Apple's published design *principles* (Human Interface Guidelines, Liquid Glass materials) with our own assets.
- **Do not ship Apple-owned assets on the web:** no SF Pro font files, no SF Symbols glyphs, no Apple logos or device frames from Apple's design resources. Their licences restrict use to Apple platforms.
- Use the system font stack (`-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`) so iPhones render San Francisco natively, and open-licence icons (e.g. Lucide, MIT) or our own SVGs.

## Code and data
- New npm dependencies: permissive licences only (MIT, Apache-2.0, BSD, ISC); the architect approves each one.
- Google Places or Yelp data, if ever added, must follow their display and caching terms (see `docs/01`).
