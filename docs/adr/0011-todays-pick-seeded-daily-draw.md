# 0011. Today's pick is a deterministic seeded daily draw, not popularity

## Status
accepted (software-architect, 2026-12-14). It records the design already built in `netlify/lib/picks.ts` and `netlify/functions/today.mts` and tested in `tests/unit/picks.test.ts`; it changes no decision D1–D5.

## Context
The Home screen shows one "Today's pick" and a short list of upcoming days (`GET /api/today?days=N`, `docs/api-contracts.md`). A list like this invites words such as "trending", "popular" or "top rated". We have no data that supports them. TheMealDB has no rating, review, popularity or vote fields (`docs/01-use-case-and-scoring.md` §1.2), and we collect no usage data: there are no accounts on the public site, no analytics (`secrets-and-least-privilege`: no third-party scripts) and no database other than Netlify Blobs (D1). Counting views in Blobs would add a write on every page view, a store to size and clean, and a number that a handful of visitors could steer. The pick also has to be the same for every visitor all day, cheap to compute in a 60-second function, cacheable at the CDN, and testable offline.

## Decision
We will choose the pick with a deterministic, seeded, weighted draw over our own curated data, and we will say so on screen.
- **Candidates:** every dish in `data/restaurants.json` that has an `idMeal` and a stored match of at least 0.50 (the "Close match" and "Similar dish" labels). A poor match is never picked.
- **Weight:** `1 / sqrt(rank) × match²`, so a better signature rank and a closer recipe match are drawn more often. Recipe completeness is shown with the pick but is not part of the weight.
- **Seed:** the calendar date in `America/New_York` (`PICK_TIMEZONE`), hashed with FNV-1a into a mulberry32 generator. The candidate pool is sorted by a stable key first, so the order of `restaurants.json` does not change the result.
- **No repeat:** the first choice is never the dish actually chosen the day before. Because yesterday's choice depends on the day before it, the chain starts at a fixed epoch (`PICK_EPOCH = 2026-01-01`) and walks forward, memoised per candidate list. If a recipe lookup fails, the function tries the next candidate (at most 6); only that degraded case can repeat a dish.
- **Contract:** the response carries `method`, a plain sentence that says this is a fixed daily rotation and not a popularity or trend ranking, plus `reasons[]` built only from our data and the recipe's own fields. The route is anonymous, never calls Supabase, and answers with `Cache-Control: public, max-age=300`.
- **Wording:** the UI never labels the pick "trending", "popular", "most loved" or "top rated".

## Consequences
The pick is honest, free, private and reproducible: any date's pick can be recomputed in a unit test, and every visitor and every CDN edge sees the same answer for the whole day. It needs no new store, function or dependency. It does not reflect what people like. If real popularity data is ever wanted, it needs a new data source and a new ADR, and the `method` text must change with it. Editing `restaurants.json` (adding a dish, or changing a rank or match) changes the candidate list, so the sequence of past and future picks can shift from that day on; that is acceptable because picks are not stored or promised. Walking from the epoch costs one weighted shuffle per day since 2026-01-01 on a cold instance (memoised afterwards), which grows by 365 a year; if it ever shows in function duration, move the epoch forward. The day changes at midnight New York time, not the visitor's local midnight, and a cached response can lag the change by up to five minutes.
