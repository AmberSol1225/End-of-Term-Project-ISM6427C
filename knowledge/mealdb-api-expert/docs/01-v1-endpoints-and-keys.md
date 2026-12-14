# TheMealDB v1 endpoints and keys

Source: https://www.themealdb.com/api.php (read 2026-12-14). Agent guide: https://www.themealdb.com/AGENTS.md

## Keys
- Base URL: `https://www.themealdb.com/api/json/v1/{API_KEY}/`.
- "You can use the test API key "1" during development of your app or for educational use." "However you must become a supporter if releasing publicly on an appstore."
- Supporters get the v2 beta: multi-ingredient filters, adding meals and images, and listing the full database "rather than limited to 100 items".
- In this project the key lives in `MEALDB_API_KEY` (default `1`) and is used only inside Netlify Functions.

## Free (v1) endpoints
| Goal | Path |
|---|---|
| Search by name | `search.php?s=Arrabiata` |
| List by first letter | `search.php?f=a` |
| Full meal by id | `lookup.php?i=52772` |
| One random meal | `random.php` |
| Category details | `categories.php` |
| List categories / areas / ingredients | `list.php?c=list`, `list.php?a=list`, `list.php?i=list` |
| Filter by one ingredient | `filter.php?i=chicken_breast` |
| Filter by category | `filter.php?c=Seafood` |
| Filter by area | `filter.php?a=Canadian` |

## Premium only (v2, supporter key)
- `randomselection.php` (10 random), `latest.php`, multi-ingredient `filter.php?i=chicken_breast,garlic,salt`.
- Our app must work without these. A what's-in-my-fridge feature on the free key filters by **one** ingredient and does the rest in our own code (see `../examples/02-whats-in-my-fridge.md`).

## Encoding
- AGENTS.md: "Use URL encoding for user-supplied query values. Spaces may also be represented by underscores in documented filter values."
- SKILL.md: "Do not place untrusted input into a URL without encoding it." Use `encodeURIComponent`.

## Areas relevant to South Florida
`list.php?a=list` (read 2026-12-14) includes Cuban, Puerto Rican, Haitian, Jamaican, Dominican, Colombian, Venezuelan, Peruvian, Mexican, Bahamian, Trinidadian, Brazilian, Argentine, Salvadoran, Honduran, Nicaraguan, Guatemalan, Spanish, Italian, Greek, Japanese, Chinese, Thai and American. Use these exact strings for `filter.php?a=`.
