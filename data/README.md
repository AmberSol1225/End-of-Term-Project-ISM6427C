# data/ notes (Wave A, restaurant-data-curator, 2026-12-14)

`restaurants.json` follows the closed schema in `.claude/skills/restaurant-data-curation/SKILL.md`. Fields in the brief that the schema does not have (`description`, `mealName`, `verified`, match label) live here instead, so the validator stays strict.

## Dishes: TheMealDB match and review fields

Match formula (`recipe-scoring`): `0.50 * nameSim + 0.20 * area + 0.15 * category + 0.15 * jaccard`. The matched meal is the best candidate checked. Labels: >= 0.75 Close match, 0.50-0.74 Similar dish, < 0.50 No home recipe yet. Re-scored by Basil with `matchScore()` against live lookups on 2026-12-14.

| Restaurant | Dish (rank) | idMeal | strMeal | Match | Label | Verified by fetch? |
|---|---|---|---|---|---|---|
| Versailles | Ropa Vieja (1) | null | best candidate Braised Beef Chilli 52826, not used | 0.17 | No home recipe yet | Sources from search results only |
| Versailles | Croquetas (2) | null | best candidate Ham croquetas 53179, not used | 0.28 | No home recipe yet | Search results only |
| Coyo Taco | Birria Tacos (1) | null | best candidate Braised Beef Chilli 52826, not used | 0.37 | No home recipe yet | Search results only |
| Coyo Taco | Baja Fish Tacos (2) | 52819 | Cajun spiced fish tacos | 0.58 | Similar dish | Search results only; lookup confirmed |
| Casa Juancho | Paella Marinera (1) | 53151 | Paella | 0.61 | Similar dish | Search results only; lookup confirmed |
| Casa Juancho | Gambas al Ajillo (2) | 53144 | Gambas al ajillo | 0.89 | Close match | Search results only; lookup confirmed |
| Ariete | Pastrami-Style Wagyu Short Rib (1) | null | none | 0.16 | No home recipe yet | Search results only |
| Ariete | Wood-Grilled Oysters with Bone Marrow Butter (2) | null | none | 0.15 | No home recipe yet | Search results only |
| Jerk Machine | Jerk Chicken (1) | 52937 | Jerk chicken with rice & peas | 0.62 | Similar dish | Search results only; fixture confirmed |
| Jerk Machine | Oxtail (2) | 52943 | Oxtail with broad beans | 0.56 | Similar dish | Search results only; lookup confirmed |
| Fiwe | Jerk Chicken (1) | null | best candidate 52937, not used | 0.42 | No home recipe yet | Search results only |
| Fiwe | Oxtail (2) | null | best candidate 52943, not used | 0.36 | No home recipe yet | Search results only |
| Fiwe | Goat Curry (3) | 53354 | Jamaican Curry Goat | 0.52 | Similar dish | Search results only; lookup confirmed |

Dish descriptions (own words, for the UI copy, not in JSON):
- Ropa Vieja: shredded beef braised in a tomato and wine sauce.
- Croquetas: fried creamy-filled croquettes, a Cuban-Spanish bar snack.
- Birria Tacos: beef birria, slow-braised with dried chilies, served with broth.
- Baja Fish Tacos: crispy fish tacos in the Baja style.
- Paella Marinera: seafood paella with shellfish and squid.
- Gambas al Ajillo: shrimp sauteed in olive oil and garlic.
- Pastrami-Style Wagyu Short Rib: short rib with a pastrami-like texture.
- Wood-Grilled Oysters: oysters grilled over wood with bone marrow butter.
- Jerk Chicken: chicken marinated in jerk spices and grilled or roasted.
- Oxtail: braised oxtail with beans and peppers.
- Goat Curry: goat cooked in Jamaican curry spices.

## Lookups and fetches (2026-12-14)
- Recorded fixtures (`tests/fixtures/mealdb/`): `lookup-52937.json`, `filter-area-Jamaican.json`, `filter-area-Spanish.json`, `filter-area-Mexican.json`, Cuban and Haitian (both `null`).
- Live `lookup.php` via WebFetch for 52819, 53144, 53151, 52872, 53179, 52943, 53354, 52826. The WebFetch summaries returned idMeal, strMeal, strCategory, strArea and ingredients. They were not raw JSON, so re-check against the raw response before relying on them. 52872 (Spanish Tortilla) was looked up but not used, since the Casa Juancho tortilla claim was dropped.
- Cuban and Haitian have no TheMealDB meals (fixtures), so the Cuban dishes map to null.

## Sources: fetch status
- Not reachable from this session (DNS failed): www.versaillesrestaurant.com, www.coyotaco.com, www.browardpalmbeach.com. Their claims rest on search snippets, and the restaurant websites are unverified.
- Delivery apps (DoorDash, Uber Eats) were read only for the search snippets. They are not used as sources, because the validator bans them.
- Dropped: Tap Tap (Haitian, Miami Beach) because it is marked closed; Curly's Caribbean Flava because one listing shows it closed; Mama Tea's because no official site was found; Blue Mountain (Lauderhill) because its identity is unconfirmed.
- Jerk Machine's website (jerkmachine.com) comes from a directory listing, not from the site. Fiwe's website is a builder's About page, not the homepage.

## Known gaps
- No lat/lng: no source with coordinates was reached. `validate-restaurants.mjs` requires `lat` and `lng`, so the file fails that check until those are either sourced or made optional.
- Haitian: no restaurant added. Chez Le Bebe, Chef Creole and Naomi's Garden were seen in search results only, unfetched.
- Caribbean (Fiwe): by the §1.4 rule, area is null, so the area term scores 0 and the two strongest dishes fall below 0.5. Decide whether dish-level area is allowed (Basil).
- Goat Curry (Fiwe) re-scored at 0.52 (name overlap 2 of 3 tokens), so it is no longer on the threshold.
