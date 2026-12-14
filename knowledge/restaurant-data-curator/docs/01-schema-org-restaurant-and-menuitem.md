# schema.org: Restaurant, Menu, MenuItem

Sources (read 2026-12-14):
- https://schema.org/Restaurant
- https://schema.org/MenuItem

We use schema.org two ways. Its vocabulary guides the field names in `data/restaurants.json`, and a restaurant page can embed JSON-LD built from that file (see `examples/03-jsonld-from-entry.mjs`).

## Restaurant (Thing > Organization/Place > LocalBusiness > FoodEstablishment > Restaurant)
These properties come from FoodEstablishment and from LocalBusiness/Place:

| Property | Expected type | Note for us |
|---|---|---|
| `servesCuisine` | Text | "The cuisine of the restaurant." Maps to our `cuisine`. |
| `hasMenu` | Menu, Text or URL | "Either the actual menu as a structured representation, as text, or a URL of the menu." Supersedes `menu`. |
| `acceptsReservations` | Boolean, Text or URL | We don't store it. |
| `priceRange` | Text | Example `$$$`. We don't store it unless sourced. |
| `openingHours` | Text | e.g. `Mo-Fr 11:00-22:00`, using two-letter days and 24:00 times. We don't store hours because they go stale fast. |
| `address` | PostalAddress or Text | We store `city` only. |
| `geo` | GeoCoordinates or GeoShape | Our `lat`/`lng`. |
| `telephone`, `url`, `sameAs` | Text / URL | `url` ↔ our `website`. `sameAs` is for an "official website" or Wikidata page. |

## MenuItem (Thing > Intangible > MenuItem)
"A food or drink item listed in a menu or menu section."
- Its own properties: `menuAddOn`, `nutrition` (NutritionInformation), `offers` (Offer or Demand), and `suitableForDiet` (e.g. `https://schema.org/GlutenFreeDiet`).
- Everything else comes from Thing: `name`, `description`, `image`, `identifier`, `url`, `sameAs` and so on.
- **MenuItem has no `inLanguage`.** The official example puts `inLanguage` on the `Menu`, which is a CreativeWork. We caught this mistake in our own example. For screen readers we mark a Spanish dish name with `lang="es"` in the HTML instead (our `nameLang` field).
- Nesting used in the official examples: `Restaurant.hasMenu → Menu.hasMenuSection → MenuSection.hasMenuItem → MenuItem`. A MenuSection can contain further MenuSections.
- A price goes in `offers: {"@type":"Offer","price":"3.50","priceCurrency":"USD"}`. We **do not** publish prices, because they change and we don't re-check them.

## Our rules derived from this
- Describe only what we sourced. No `aggregateRating`, prices or hours we have not checked.
- Embed JSON-LD safely. Escape `<`, `>` and `&` as `<` and so on, because `JSON.stringify` does not, and a name containing `</script>` would otherwise break out of the tag.
- Validate generated markup with https://validator.schema.org/ before shipping. This is a manual step and was not run here.
