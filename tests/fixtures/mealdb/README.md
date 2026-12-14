# Recorded TheMealDB responses

Captured **2026-12-14** with the development key `1`, one polite request per file, 1 s apart. Each file is the exact JSON body returned (HTTP 200). No images are stored, only URLs.

**Tests must use these files and never call TheMealDB live.**

| File | Request |
|---|---|
| `lookup-52937.json` | https://www.themealdb.com/api/json/v1/1/lookup.php?i=52937 (Jerk chicken with rice & peas, 20 ingredient slots, all measures set) |
| `list-areas.json` | https://www.themealdb.com/api/json/v1/1/list.php?a=list (195 areas; `Dominican` appears twice) |
| `filter-area-Jamaican.json` | https://www.themealdb.com/api/json/v1/1/filter.php?a=Jamaican (27 meals) |
| `filter-area-Spanish.json` | .../filter.php?a=Spanish (48 meals) |
| `filter-area-Mexican.json` | .../filter.php?a=Mexican (6 meals) |
| `filter-area-<Area>.json` for Cuban, Haitian, Dominican, Puerto_Rican, Colombian, Venezuelan, Peruvian, Nicaraguan, Bahamian, Trinidadian, American, Salvadoran, Honduran, Guatemalan | .../filter.php?a=<Area> (`Puerto Rican` URL-encoded as `Puerto%20Rican`); all return `{"meals":null}` |

Recipe data and imagery: TheMealDB (https://www.themealdb.com/).
