# Recorded TheMealDB responses

Captured 2026-12-14 with the development key `1`. Each file is the exact JSON body of the request named below. Use them in tests and examples instead of live calls.

| File | Request |
|---|---|
| `lookup-52772.json` | https://www.themealdb.com/api/json/v1/1/lookup.php?i=52772 |
| `lookup-52850.json` | https://www.themealdb.com/api/json/v1/1/lookup.php?i=52850 |
| `lookup-52820.json` | https://www.themealdb.com/api/json/v1/1/lookup.php?i=52820 |
| `search-arrabiata.json` | https://www.themealdb.com/api/json/v1/1/search.php?s=Arrabiata |
| `search-no-match.json` | https://www.themealdb.com/api/json/v1/1/search.php?s=zzqqxx |
| `filter-chicken_breast.json` | https://www.themealdb.com/api/json/v1/1/filter.php?i=chicken_breast |

Things these real responses show:
- Unused slots can be `""` **or** `null` (52772 mixes both; 52850 uses `""` up to 20).
- A measure can be odd free text (`"4 pounded to 1cm thickness"`, `"Handful"`, `"1 tin "` with a trailing space).
- The same ingredient can appear twice (52820 lists `plain flour` in slots 2 and 10).
- Filter results now include `strArea` and `strCountry`, and `strArea` can be `null` while `strCountry` is set (e.g. 53466). Lookup records also carry `strCountry` and `strMealAlternate`. These fields are not on the api.php page; treat them as optional.
- No match returns HTTP 200 with `{"meals":null}`.
