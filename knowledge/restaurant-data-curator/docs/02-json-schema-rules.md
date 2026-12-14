# JSON Schema ideas our validator applies

Source (read 2026-12-14): https://json-schema.org/understanding-json-schema/reference/object

The project validates `data/restaurants.json` with a dependency-free script (`examples/validate-restaurants.mjs`) rather than a JSON Schema library. The rules still follow JSON Schema's object keywords, so a later move to a real schema plus a validator such as Ajv stays mechanical. That move is not decided; it would be an ADR for the software-architect.

| JSON Schema keyword | What the docs say | How we apply it |
|---|---|---|
| `properties` | Maps property names to schemas. "By default, leaving out properties is valid." | Each key has a type check. |
| `required` | "Takes an array of zero or more strings", the names that must be present. "In Draft 4, `required` must contain at least one string." | `RESTAURANT_REQUIRED` and `DISH_REQUIRED`. |
| `additionalProperties: false` | Any property not in `properties` or `patternProperties` makes the object invalid. | Closed objects: an unknown key such as `rating` is an error. This catches typos (`idmeal`) and unsourced extras. |
| `additionalProperties` + `allOf` | It "only recognizes properties declared in the same subschema", so it can block extending a closed schema. | We don't use `allOf`. If we ever do, use `unevaluatedProperties: false` instead. |
| `unevaluatedProperties` | Like `additionalProperties`, but it also sees properties declared in subschemas (`allOf`, `if/then`). | Noted for a future real schema. |
| `patternProperties` | Applies a schema to keys matching a regex. | Not needed now. |

## Rules JSON Schema can't express (checked in code)
- `match < 0.5` ⇒ `idMeal: null`, and `match ≥ 0.5` ⇒ an `idMeal` (skill rule 5).
- Dish ranks are exactly `1..n` per restaurant.
- `checked` dates are not after the file's `updated` date and not older than about 3 months (rule 7).
- Slugs are unique across the file.
- Sources must not come from Yelp, Google Maps, TripAdvisor or delivery apps (rule 2).
- `area`, when set, must appear in TheMealDB's live area list (rule 4).
