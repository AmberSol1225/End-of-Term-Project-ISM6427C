# Sourcing restaurant facts responsibly

Sources (read 2026-12-14). The project's own decisions:
- `.claude/skills/restaurant-data-curation/SKILL.md` (rules 1–8)
- `docs/01-use-case-and-scoring.md` §1.2
- Review and delivery sites (for example Yelp, https://terms.yelp.com/) restrict automated collection in their terms. Their clauses were **not re-read** in this session, so treat any specific wording as unverified. The project rule (never scrape them) stands either way.

## Checklist for every restaurant or dish
1. There is a primary source: the restaurant's own website or menu page. A reputable local article (a newspaper or a city magazine's "best of" list) counts as a second source for "signature" status.
2. Each source has `url` (https) and `checked` (YYYY-MM-DD, the day you actually opened it).
3. The dish names are written as the restaurant writes them. Spanish or Haitian Creole names get `nameLang` (`es`, `ht`).
4. No logos, menu photos or copied descriptions. Use the name as plain text and link to the restaurant's own site (the `attribution-and-licensing` skill).
5. Run `node knowledge/restaurant-data-curator/examples/validate-restaurants.mjs data/restaurants.json` before proposing a change.
6. Re-check sources every 3 months. If a restaurant has closed, remove it.

## What not to do
- Don't scrape review or delivery sites. Read a page by hand to decide; don't bulk-copy.
- Don't invent `checked` dates, ratings, prices or opening hours.
- Don't commit the sample data in `examples/`. Its restaurants are fictional.
