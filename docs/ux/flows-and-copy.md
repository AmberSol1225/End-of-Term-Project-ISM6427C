# Flows, screens and copy (Wren, Wave A, 2026-12-14)

Audience: Ines (front end, `public/`), Mira (auth pages), Kai (manifest, service worker, install UI), Sable (visuals), Prue (tests). Everything below is a spec, not code. Nothing here was run: I have no shell, so the copy lint in `knowledge/ux-designer-apple-hig/examples/01-copy-and-states-lint.mjs` was **not** run (see section 13).

## 0. Read this first

### 0.1 App name (decided here, apply everywhere)

| Where | Value |
|---|---|
| App name (manifest `name`) | **SoFlo Plates: Cook South Florida's Favorite Dishes** (the value already in `docs/02-pwa-installability.md` section 2.1) |
| **`short_name`** | **SoFlo Plates** (12 characters, the limit asked for) |
| Header wordmark, install button, update toast, page titles | **SoFlo Plates** |
| `<title>` pattern | `<Screen name> · SoFlo Plates`. Home is `SoFlo Plates: cook South Florida's favorite dishes`. |
| Retired | "South Florida Home Kitchen" (the temporary `public/index.html` text). Kai and Ines replace it. |

Why this one: it is already in the manifest sketch in docs/02, it is short enough for a Home Screen label, and "Plates" says dishes, not a single restaurant. The lead can veto it. If the name changes, it changes in exactly two places: the manifest and one string constant in `public/js/` (Ines: keep the name in one constant).

### 0.2 Decisions I made, and why (the lead can overrule)

1. **Only `super_admin` opens the console.** CLAUDE.md (D5, 2026-12-14) says so. `docs/03` section 3.5, `docs/04` section 4.7 and `docs/security-supabase-auth.md` still say `CONSOLE_ROLES = ["super_admin","admin"]`. I follow CLAUDE.md. A signed-in `admin` sees the same "no access" screen as a `user`. Teo/Mira must change `roles.ts` and the docs to match (see Needs from others).
2. **"Today's pick", not "trending".** See section 3.2.
3. **Tab bar has five tabs: Home · Restaurants · Search · Saved · Agents.** The `apple-hig-ux` skill lists Restaurants · Search · Saved · Console, with Console shown only after login. The lead asked for Agents to be always shown and to lead to sign-in, and for a Home screen. The HIG says "Don't disable or hide tab bar buttons" (`knowledge/ux-designer-apple-hig/docs/01-navigation-tab-bars-and-sheets.md`), which agrees with always showing it. Five tabs fit a 320 px phone at 64 px each. I renamed Console to **Agents** because that is the word the lead used and it is a single word.
4. **No return URL after sign-in.** The callback and reset pages accept no `next` parameter (`docs/03` section 3.7). After any sign-in the app goes to `/console` if `GET /api/me` says `super_admin` (and the authenticator step is done), otherwise to `/`.
5. **The knowledge folder in `knowledge/ux-designer-apple-hig/docs/01` shows an older map** (Recipes, Fridge tabs, a password-gated console). I did not follow it. The map in section 1 replaces it. Please ask Ivo to refresh that note.
6. **Public pages never know who is signed in.** They load no supabase-js (`docs/06` P5). So there is no "Hi, name" in the header. "Sign in" is a plain link, and the Agents tab decides what to show after it loads `js/auth.js`.

### 0.3 Honest-wording rules (copy lint, applies to every string in the app)

Never use: "trending", "popular", "top rated", "top-rated", "best", "rating", "stars", "quality", "the restaurant's recipe", "official recipe", "healthy", "allergy-friendly", "gluten-free", "halal", "kosher", "vegan" as a claim. Why: TheMealDB has no ratings or popularity (`docs/01` section 1.2), and recipes must not be called allergen- or diet-safe (`knowledge/mealdb-api-expert/docs/03`).
Always use: "Signature dish #n" (curated), "Close match" / "Similar dish" / "No home recipe yet" (match), "Recipe completeness n/100" (completeness), "Home-cook version inspired by [dish] at [restaurant]".
Error and loading copy must not contain: status codes, URLs, the words "status", "token", "stack", "exception", "null", "undefined", "API key" (the lint's leak list). Actions are one or two words.

### 0.4 Routes I assume (Ines and Teo to confirm)

| Screen | Route | Notes |
|---|---|---|
| Home | `/` | router view |
| Restaurants | `/restaurants` | |
| Restaurant | `/restaurants/:slug` | |
| Recipe | `/recipe/:idMeal` | optional `?r=<slug>&dish=<rank>` adds the "inspired by" line. (`docs/05` shows `/restaurants/:slug/dishes/:dish`; I prefer a flat recipe route so Search, Saved and Today's pick reach it without a restaurant.) |
| Search | `/search?q=` | |
| Saved | `/saved` | |
| How it works | `/how-it-works` | |
| Resources | `/resources` | |
| Guide | `/guide/` | its own static page (a trailing-slash folder), so it loads with no router and works if the app is broken |
| Offline fallback | `/offline.html` | static |
| Auth | `/auth/login.html`, `/auth/register.html`, `/auth/forgot.html`, `/auth/reset.html`, `/auth/callback.html`, `/auth/mfa.html` (new: enrol and challenge) | separate documents (`docs/03` section 3.2) |
| Console | `/console`, `/console/agents/:slug`, `/console/proposals/:id` | router views loaded on demand (`docs/06` P8) |

(`docs/security-supabase-auth.md` R9 writes the redirect URLs without `.html`. `docs/03` and `docs/06` use `.html`. I use `.html`; Mira and Otis must make the Supabase redirect list match.)

---

## 1. Navigation (task item 8)

### 1.1 Items and where they live

| Item | Phone (under 768 px) | Desktop / tablet (768 px and up) |
|---|---|---|
| Home | Tab | Header link |
| Restaurants | Tab | Header link |
| Search | Tab | Header search field + link |
| Saved | Tab | Header link |
| Agents | Tab (always shown) | Header link (always shown) |
| How it works | Footer link | Header link |
| Resources | Footer link | Header link |
| Guide | Footer link | Header link |
| Sign in | Footer link | Header link, right-aligned |
| Install app | Footer link (and a card on Home) | Footer link |

Phone wireframe:

```
┌────────────────────────────┐
│ ‹ Restaurants     (inline) │  <- navigation bar: back button + title when scrolled
│ Versailles Cuban Café      │  <- large title (top-level and detail screens)
│ ...content...              │
│ ── footer ──────────────── │  <- end of every list page, above the tab bar
│ How it works · Resources · │
│ Guide · Sign in · Install  │
│ Recipe data and imagery:   │
│ TheMealDB. Not affiliated  │
│ with the restaurants listed│
├────────────────────────────┤
│ Home Rest. Search Saved Agents│  <- tab bar, labels always visible, 44 px+ tall
└────────────────────────────┘
```

Desktop header: `SoFlo Plates` wordmark (link to Home) · Home · Restaurants · Saved · How it works · Resources · Guide · Agents · [Search field] · Sign in. The footer repeats How it works, Resources, Guide, the TheMealDB credit and the disclaimer.

### 1.2 Rules

- Tab bar shows a label under every icon. Each tab keeps its own scroll position and back stack (HIG tab bars). Tab bar is visible on every screen except `/auth/*`, `/guide/` and a full-screen dialog. Tab bar is not shown on the console proposal review page (a full-page task) but the in-app back button is.
- **Agents is always shown.** Tapping it opens `/console`. `/console` first renders only a neutral skeleton titled "Agents" with no agent names, no counts and no hints. It then loads `js/auth.js` and calls `GET /api/me`:
  - no session, or 401 `auth_required` / `auth_invalid`: go to `/auth/login.html`;
  - 200 with role `super_admin` and `aal2`: show the console;
  - 200 with role `super_admin` but not `aal2`, or 403 `mfa_required`: go to `/auth/mfa.html`;
  - 200 with any other role, or 403 `forbidden_role` / `profile_mismatch`: show the "no access" screen (section 10.8);
  - 403 `no_profile`: show the "account isn't set up" screen;
  - 503: show the "sign-in unavailable" screen with Try again.
  Nothing from `/api/agents` is requested before the role check passes, and the static HTML and JS bundle of the console views contain no agent names or prompts.
- Offline: Agents shows "The Agent Console needs a connection." (section 10.9). The tab itself stays.
- Current tab or link: `aria-current="page"`. Visual state is not colour-only (a filled icon plus a bolder label).
- Landmarks: `<header>`, `<nav aria-label="Main">` (tab bar or header nav), `<main id="main">`, `<footer>`. A second `<nav aria-label="Footer">` inside the footer. First focusable element on every page is a "Skip to content" link.
- On every view change: update `<title>`, move focus to the new `<h1>` (`tabindex="-1"`), and announce nothing extra.
- Bottom bar must not cover focused elements (SC 2.4.11): `scroll-padding-bottom` equal to tab bar height plus safe-area inset; the same for a sticky top bar.

---

## 2. Shared patterns (used by every screen)

### 2.1 State vocabulary

Every screen below fills in loading, empty, error, offline (or says why one does not apply). Shared pieces:

| Piece | Behaviour | Copy |
|---|---|---|
| Skeleton | Same size as real content, no spinner for lists. A visually hidden `role="status"` line says the text once. | per screen |
| Offline banner | Inline, below the nav bar, not an alert. `role="status"`. Appears and disappears with `online`/`offline` events. | "You're offline. Showing saved data." |
| Inline error | Title (what happened) + one sentence (why or what still works) + action(s). Never "Error". | per screen |
| Toast | Bottom, above the tab bar. `role="status"`, polite. Stays until dismissed or at least 10 s if it has an action; pauses while hovered or focused. Dismiss button 44 px. | per screen |
| Sheet | Native `<dialog>` opened with `showModal()`: focus trap, Esc closes, focus returns to the trigger. Bottom-anchored on phone, centred on desktop. Only one at a time. | per screen |
| Alert | Native `<dialog>`, no default button, Cancel on the leading side, buttons 44x44 or larger with at least 8 px between them. Used only for publishing and rejecting. | section 11 |

### 2.2 Offline and connection copy (shared)

- Banner: "You're offline. Showing saved data."
- A network call fails while "online": inline error "Couldn't reach the server" / "Check your connection and try again." / **Try again**.
- Slow load (over 8 s): add under the skeleton "Still loading. This can take a moment on a slow connection."

### 2.3 Focus and motion (all screens)

- Transitions 200 to 300 ms, fades only under `prefers-reduced-motion: reduce` (no zoom, slide or blur animation).
- Focus ring `outline: 3px solid var(--accent); outline-offset: 2px`, 3:1 against all backgrounds including glass (Sable verifies).
- Targets: aim 44x44 CSS px, floor 24x24 (SC 2.5.8). Anything between 24 and 44 needs a note in this doc. Accepted at 36 px after wave C: the small secondary controls listed in section 14.4.
- Dish names marked `nameLang` (`es`, `ht`) get `lang` on the element holding the name.
- Pull to refresh is an extra. Every list also has a visible "Try again" or refresh control.

---

## 3. Home (task item 1)

**Purpose.** In one screen: something appetising to cook today, a look at the next few days, and a way into the restaurant list. One thumb, one glance.

**Route** `/`. **Title** (`<h1>`): "Cook a South Florida favorite".

### 3.1 Structure (top to bottom)

```
Navigation bar (SoFlo Plates · Sign in on desktop)
[offline banner when offline]
h1  Cook a South Florida favorite
── Section: Today's pick ───────────────────────────────
 Hero card (photo 16:10, scrim, text on scrim)
   label:   Today's pick · Wed, Dec 16
   h2:      Ropa Vieja                     (lang="es" if nameLang)
   line:    Home-cook version inspired by the dish at Example Café
   chips:   Close match   ·   Recipe completeness 90/100
   [ Cook this ]   (primary, links to the recipe)     [ Save for offline ]
 Disclosure (button "Why this one"):
   • Signature dish #1 at Example Café (our team's pick from their menu)
   • Close match: a TheMealDB recipe with a very similar name and ingredients
   • Recipe completeness 90/100: full ingredient list, steps and a video
   • Picked by today's draw (wave C: not "every dish gets a turn", see section 14.1 a)
 One-line "How we pick" with link "More on How it works"
── Section: Next few days ──────────────────────────────
 h2 Next few days   (horizontal list of 5 cards, also a vertical list at 200% zoom / 320 px)
 card: weekday + date, photo (small), dish name, restaurant, "Close match"
 [ Save all 5 for offline ]
── Section: Pick a South Florida restaurant ────────────
 h2 Pick a South Florida restaurant
 search field? no (the full list is on Restaurants)
 6 restaurant cards (name, cuisine, city, chevron)
 [ See all restaurants ]
── Install card (only when installable and not standalone) ──
── Footer ──────────────────────────────────────────────
```

### 3.2 Why "Today's pick" (the lead asked for "today's most trending recipe")

- TheMealDB has **no** popularity, views, ratings or votes (`docs/01` section 1.2; meal fields listed there). We run no analytics that could measure what people cook. So any word like "trending", "popular" or "most cooked" would be a claim we cannot back up.
- What the pick really is: **a daily rotation through our curated signature dishes**, limited to dishes that have a good home recipe, ordered by a fixed shuffle so everybody sees the same pick on the same day.
- So the label is "Today's pick": it says "we chose it for today" and nothing more. The "Why this one" list shows the real reasons, each one a fact we hold (curated rank, match label, completeness, video, rotation). The one-line "How we pick" admits it is not a popularity contest.
- The same words are used on How it works (section 7) so the two never disagree.

**How we pick (one line, shown under the hero, wave C wording):** "We pick one signature dish a day from those with a home recipe. Dishes our team ranks higher and closer matches come up more often. It isn't based on popularity, because TheMealDB doesn't have any."

**Proposed pick rule. SUPERSEDED in wave C by the built rule in section 14.1 (a): a seeded, weighted daily draw that includes "Similar dish" matches of 0.50 or more.** Original proposal (Basil implements, Teo confirms; I only need the outcome and the reasons to be deterministic and explainable):
1. Eligible dishes: `idMeal` is not null and match label is "Close match" (`match >= 0.75`).
2. Stable order: sort eligible dishes by restaurant slug, then rank. Let `n` be the count.
3. Day number: whole days since 2026-01-01 in the `America/New_York` zone (so the pick changes at midnight Eastern for everybody in South Florida).
4. Cycle = `floor(day / n)`. Within a cycle, order the dishes with a shuffle seeded by the cycle number. The pick is the dish at position `day mod n`. Every dish gets a turn before any repeat, and the "Next few days" cards are the same function for the next 5 days.
5. If `n` is under 6, show only as many "Next few days" cards as there are other dishes, and no repeats inside the row.
Reasons shown are generated from the same fields: rank, match label, completeness (if known), `strYoutube` present, and the rotation line.

### 3.3 Copy (exact)

| Element | Copy |
|---|---|
| h1 | Cook a South Florida favorite |
| Hero eyebrow | Today's pick · {Wed, Dec 16} |
| Hero subline | Home-cook version inspired by the dish at {Restaurant} |
| Primary button | Cook this |
| Secondary button | Save for offline (after saving: "Saved. Remove") |
| Disclosure button | Why this one |
| Reasons (wave C, built by `buildReasons`; short facts, no full sentences) | "Signature dish #{rank} at {Restaurant}" · "Close match for this dish" or "A similar dish, so read the ingredients first" · "Complete recipe with video" / "Complete recipe" / "Includes a video" · "{Cuisine} cuisine" · "Picked by today's draw" |
| How we pick | We pick one signature dish a day from those with a home recipe. Dishes our team ranks higher and closer matches come up more often. It isn't based on popularity, because TheMealDB doesn't have any. |
| Link after it | How picks work |
| Section 2 h2 | Next few days |
| Day card | {Thu, Dec 17} · {Dish} · {Restaurant} · Close match |
| Bulk button | Save all 5 for offline |
| Bulk result (toast) | "5 recipes saved for offline." / "Saved 3 of 5. Not enough space for the rest." |
| Section 3 h2 | Pick a South Florida restaurant |
| Section 3 link | See all restaurants |
| Install card | Install SoFlo Plates / "Add it to your Home Screen to cook without a browser bar." / Install · Not now |

### 3.4 States

| State | What the user sees |
|---|---|
| Loading | Hero skeleton (photo block, 3 text lines, 2 chip blocks), 5 day-card skeletons, 4 restaurant skeletons. Hidden status: "Loading today's pick and restaurants". The tab bar stays usable. |
| Empty | No restaurants in the data: "No restaurants yet" / "Check back soon. We're adding more." (no action). No eligible dish for the pick: the Today's pick section is replaced by "No pick today" / "We're still matching dishes to recipes. Browse the restaurants instead." / **See restaurants**. |
| Error | Sections fail on their own. Pick: "Couldn't load today's pick" / "Your other sections still work." / **Try again**. Restaurants: "Couldn't load restaurants" / "Check your connection and try again." / **Try again**. |
| Offline | Banner "You're offline. Showing saved data." Pick and list come from the cached restaurant data (stale-while-revalidate, `docs/02` section 2.3). The pick is computed on the phone from cached data, so it still shows. If nothing was ever cached: "You're offline" / "Open the app once with a connection to see restaurants. Saved recipes still work." / **Open Saved**. |
| Partial | Pick found but its recipe details (completeness, video) failed to load: show the card without the completeness chip and say nothing is missing; "Cook this" still links. |

### 3.5 Accessibility notes

- One `<h1>`; sections are `<section aria-labelledby>` with `<h2>`.
- Hero text sits on a scrim, not bare on the photo. Text on the scrim must be 4.5:1 over the brightest and darkest photo (Sable).
- Hero photo `alt` is the meal name. The photo is also the only image in the link, so the whole card is **one** link ("Cook this") plus the separate Save and "Why this one" buttons. No nested interactive elements.
- "Why this one" is a `<button aria-expanded aria-controls>` toggling a `<ul>`. Not hover-only.
- The "Next few days" row is a plain list of links. If it scrolls horizontally, it is a labelled region (`role="region" aria-label="Next few days" tabindex="0"`) and also has Previous/Next buttons (44 px) so keyboard and switch users are not left with swipe-only. At 320 px width or 200% zoom it stacks vertically (reflow, SC 1.4.10).
- Dates use `<time datetime>`. Weekday and date are written out ("Thursday, December 17" for screen readers via `aria-label`; the short form is visual).
- "Save for offline" announces its result in a polite status region ("Saved for offline").
- Focus order: skip link, nav, offline banner, h1, hero link, Save, Why this one, how-we-pick link, day cards (in date order), "Save all 5", restaurant cards, "See all", install card, footer.

---

## 4. Restaurants, Search and a Restaurant

### 4.1 Restaurants list (`/restaurants`)

**Purpose.** Find a restaurant fast. **h1**: "Restaurants".

Structure:
```
h1 Restaurants
[ Search restaurants ]  (type="search", label visible, clear button 44 px)
[ Sort by distance ]  (opt-in; see below)
── Near you (only when the server's geo says Florida) ──
── Miami-Dade ──  (county sections, h2)
 row: Name                         ›
      Cuban · Miami
── Broward ──   ── Palm Beach ──
footer
```
Row = one link: name (plain text), cuisine, city, chevron (decorative). No logos, no photos of menus.

Copy: h1 "Restaurants" · search label "Search restaurants" · placeholder "Name, cuisine or city" · sort button "Sort by distance" · "Near you" h2 · county h2s.

**Sort by distance (wave C: IP-derived, signed off in section 14.1 b).** The server estimates the area from the internet address for that one request (`GET /api/restaurants?sort=nearby`). There is no browser location prompt. Pressing "Sort by distance" opens a short explanation: "We estimate where you are from your internet address, only to sort this list. We don't save it." Buttons: **Sort the list** / **Not now**. Success: the list becomes one flat list under the h2 "Nearest first", each row ends with "About {n} mi", and a caption says "Distances are rough. They come from an estimate of your area." No estimate: "We couldn't tell where you are. The list stays in county order." There is no "Near you" section (opt-in only).

States: Loading: 8 skeleton rows, hidden status "Loading restaurants". Empty (no search match): "No restaurants match "{query}"" / "Try a city or a cuisine, like Cuban or Miami." / **Clear search**. Empty (no data): as Home. Error: "Couldn't load restaurants" / "Check your connection and try again." / **Try again**. Offline: banner and cached list.

A11y: the list is `<ul>` inside each county section; the search filters as you type but announces the count once, politely, after typing stops ("12 restaurants" / "No restaurants match"). Results never move focus.

### 4.2 Search (`/search?q=`)

**Purpose.** Find a restaurant or a recipe by name. **h1** "Search".

Structure: search field (autofocus is **off** so the keyboard does not cover the page on load; focus lands on the h1 and the field is the first control), then two result groups: "Restaurants" (matched client-side from cached list) and "Recipes from TheMealDB" (`GET /api/search?q=`; summaries only; each links to `/recipe/:id`). TheMealDB credit under the recipe group.

| State | Copy |
|---|---|
| Before typing | "Search for a dish or a restaurant" / "Try "ropa vieja" or "Broward"." |
| Loading | Skeleton rows; status "Searching" |
| Empty | "Nothing found for "{query}"" / "Check the spelling, or try a shorter word." / **Clear search** |
| Error | "Couldn't search recipes" / "TheMealDB isn't responding. Try again in a minute." / **Try again**. Restaurant results still show. |
| Offline | Restaurant results from cache; recipe group replaced by "Recipe search needs a connection" / "Your saved recipes still work offline." / **Open Saved** (shown, not hidden) |

A11y: the field has a visible label; results count announced politely; recipe thumbnails have `alt=""` because the name is printed beside them (decorative inside a link that has text).

### 4.3 Restaurant (`/restaurants/:slug`)

**Purpose.** See a restaurant's signature dishes, ranked, and jump to the home recipe. **h1** = restaurant name.

```
‹ Restaurants                         (back button)
h1  Example Café
Cuban · Miami · Miami-Dade            [ Visit website ↗ ]
"Dishes picked from {their menu} and local press. Last checked Dec 14, 2026."
── Signature dishes ──  (h2, ordered list)
┌ card ─────────────────────────────────┐
│ [photo]  Signature dish #1            │
│          Ropa Vieja                    │   (lang="es")
│          [Close match]  What's this?   │
│          Cook the home version  ›      │
└────────────────────────────────────────┘
┌ card (no recipe) ─────────────────────┐
│ [illustration, no photo]  Signature dish #3 │
│          Vaca Frita                    │
│          No home recipe yet            │
│  We couldn't find a TheMealDB recipe close enough to this dish, so we show none instead of a wrong one. │
└────────────────────────────────────────┘
How we choose signature dishes  (link)
Footer: Not affiliated with the restaurants listed.
```

Rules:
- Dishes are an `<ol>` sorted by `rank`. "Signature dish #1" is the curated rank, never "top rated" (`recipe-scoring`).
- Match label (plain words), from the stored `match`:
  - `>= 0.75`: **Close match**
  - `0.50 to 0.74`: **Similar dish**
  - `< 0.50` or no `idMeal`: **No home recipe yet** (never show a poor match)
- "What's this?" is a button that opens an inline disclosure under the card chip, copy: "**Close match:** the recipe has a very similar name, cuisine and ingredients. **Similar dish:** the same idea with some differences, so read the ingredients first. **No home recipe yet:** we couldn't find a recipe close enough, so we show none instead of a wrong one." One disclosure explains all three labels (same text as on How it works).
- A dish **with** a recipe is a link to `/recipe/{idMeal}?r={slug}&dish={rank}`. A dish **without** is not a link: the explanation is plain text on the card so there is no dead end.
- Restaurant name is plain text. The only external link is "Visit website" (opens in a new tab, `rel="noopener noreferrer"`, text includes "opens in a new tab" for screen readers).
- Do not use the restaurant's logo or menu photos. The dish photo is the TheMealDB photo of the **recipe**, so the card label for a photo is the recipe name: `alt` = the TheMealDB meal name (which may differ from the dish name; that is honest).

| State | Copy |
|---|---|
| Loading | Header skeleton + 3 dish-card skeletons (card size equals the real card). Status "Loading dishes". |
| Empty | Restaurant with zero dishes (should not exist; the data validator forbids it): "No dishes yet" / "We're still adding this restaurant's signature dishes." / **Back to restaurants** |
| Unknown slug | "We can't find that restaurant" / "It may have been removed." / **See restaurants** |
| Error | "Couldn't load this restaurant" / "Check your connection and try again." / **Try again** |
| Offline | Banner + cached restaurant. Recipe photos not cached show a neutral placeholder. A dish link to a recipe that isn't saved still opens; the recipe screen explains (section 5). |

A11y: back button is a real `<button>` or link with the text "Restaurants" (not an icon only), 44 px. Match chip text carries the meaning; colour is only a reinforcement. Each card's accessible name reads in order: "Signature dish 1, Ropa Vieja, Close match".

---

## 5. Recipe (`/recipe/:idMeal`)

**Purpose.** Cook it, one-handed, in a kitchen. **h1** = meal name (from TheMealDB; `lang` default `en`).

### 5.1 Structure

```
‹ Back                                   [ Kitchen mode ◻ ]
h1  Ropa Vieja (TheMealDB name, plain text; the link is in the credit line, section 14.1 d)
photo (large, alt = meal name, aspect-ratio set)
"Home-cook version inspired by Ropa Vieja at Example Café"   (only with ?r&dish)
chips:  Close match · Recipe completeness 90/100 · Category · Area
  disclosure "What's this?" (match words) + disclosure "About completeness"
Jump to:  Ingredients · Steps
h2 Ingredients  (n)
  ☐ 2 cups  rice
  ☐ Amount not listed  salt           (measure blank in TheMealDB)
h2 Steps
  1. …   2. …
h2 Video       [ Watch on YouTube ↗ ]       (only if strYoutube)
Original recipe ↗  (only if strSource)
Allergies and diets  (disclosure)
Credit: Recipe data and imagery: TheMealDB (https://www.themealdb.com/)
── bottom bar (above tab bar) ───────────
[ Save for offline ]     (toggles to "Saved ✓ · Remove")
```

### 5.2 Copy (exact)

| Element | Copy |
|---|---|
| Back | ‹ Back (when opened from a restaurant: ‹ {Restaurant}; from Saved: ‹ Saved) |
| Inspired-by line | Home-cook version inspired by {dish} at {Restaurant}. Not the restaurant's own recipe. |
| Match chips | Close match · Similar dish (no chip is shown for "No home recipe yet" because no recipe screen exists for it) |
| Match disclosure | Same three-sentence text as section 4.3, trimmed to the label shown. |
| Completeness chip | Recipe completeness: 90/100 |
| Completeness disclosure | "Based on how complete the recipe's ingredients, steps and media are. It isn't a rating and it doesn't say how it tastes." |
| Ingredients h2 | Ingredients |
| Blank measure | "Amount not listed" in muted text, before the ingredient name. We never invent a quantity or write "to taste". |
| Measure note (under h2) | Measures are shown as TheMealDB wrote them. |
| Steps h2 | Steps |
| Video (wave C, section 14.1 c) | Two buttons: **Play video here** (loads a youtube-nocookie player only after the tap; focus moves into the player) and **Watch on YouTube** (opens in a new tab). No autoplay. Nothing loads from YouTube before the tap. |
| Source | Original recipe (opens in a new tab) |
| Allergies disclosure | **Allergies and diets** / "TheMealDB isn't checked for allergies or diets. Read every ingredient before you cook." |
| Credit | Recipe data and imagery: TheMealDB (https://www.themealdb.com/) (the visible text is "TheMealDB", a link, with the full sentence in the footer of the recipe) |
| Save button | Save for offline → Saved · Remove |
| Save result (status) | "Saved for offline." / "Removed from Saved." |
| Save failure | "Couldn't save this recipe" / "Your phone is short on space. Remove one from Saved and try again." / **Open Saved** |

### 5.3 Kitchen mode

A toggle ("Kitchen mode") in the top bar and again at the top of the content (so it is reachable one-handed after scrolling: the bottom bar has it as the second control).

When on:
- Text 125% larger, line height 1.5, ingredient rows and step rows at least 56 px tall, checkboxes 28 px visual with a 56 px hit area.
- Match and completeness chips collapse into one line "More about this recipe" (a disclosure) to leave room for the cooking content.
- A **Keep screen awake** switch appears (Screen Wake Lock API) and is on by default **only if** the user turns Kitchen mode on and the browser supports it. When unsupported, the switch is shown disabled with the reason "Your browser can't keep the screen on." (shown, not hidden). The lock is released when the page is hidden and requested again when it becomes visible. Screen Wake Lock is from the `apple-hig-ux` skill and is **not re-verified live** (MDN was unreachable this session).
- Checked ingredients stay checked after reload (saved on the phone only). Copy under the h2: "Checks stay on this phone."
- Mode is remembered on this device. Announce on toggle: "Kitchen mode on" / "Kitchen mode off".

### 5.4 States

| State | Copy |
|---|---|
| Loading | Photo placeholder (fixed aspect ratio), title skeleton, 6 ingredient skeleton rows. Status "Loading recipe". |
| Empty | Only reachable from a link, so none for the screen. A TheMealDB lookup that returns no meal: "We can't find that recipe" / "TheMealDB may have removed it." / **Open Saved** (and **Back**). Never a made-up recipe. |
| Error | "TheMealDB isn't responding" / "Your saved recipes still work." / **Try again** · **Open Saved** |
| Offline, saved | Full recipe, banner "You're offline. Showing saved data." |
| Offline, not saved | "This recipe isn't saved" / "Save recipes to use them offline." / **Open Saved** |
| Partial | No video: hide the video row (no broken player). No source: hide "Original recipe". No steps detected: show the instructions as one paragraph under Steps, no fake numbering. Missing photo: neutral placeholder, `alt` still the meal name. |

### 5.5 Accessibility notes

- Ingredients are a `<ul>` of real `<input type="checkbox">` with `<label>` whose text is "measure + name" (blank measure reads "Amount not listed, salt"). Steps are `<ol>`.
- The photo `alt` is the meal name. Ingredient thumbnails, if used, are `alt=""`.
- Save for offline is an action button, **not** a toggle (wave C correction): no `aria-pressed`. The visible text and the accessible name change together, "Save for offline" then "Saved. Remove", so the name always says what pressing does. (With `aria-pressed` plus a changing label, a screen reader says "Saved. Remove, pressed", which is ambiguous.) Kitchen mode stays a real toggle: fixed label, `aria-pressed`. The result is announced in the status region.
- The bottom bar must not hide focus: `scroll-padding-bottom` = bottom bar + tab bar.
- External links say "(opens in a new tab)" (visually hidden text) and carry an icon of our own, not an Apple symbol.
- Chips are text, not images. Completeness is text first; any bar graphic is `aria-hidden`.
- Focus order: skip link, back, kitchen toggle, h1 link, jump links, chips and disclosures, ingredients (top to bottom), steps, video, source, allergies, credit, Save.
- Zoom to 200% and 320 px wide: no horizontal scroll.

---

## 6. Saved, offline fallback, install help, update toast

### 6.1 Saved (`/saved`)

**Purpose.** Cook from here with no signal. **h1** "Saved".

```
h1 Saved
(banner "Saved recipes work offline.")   (shown when offline)
list: photo · name · "Saved Dec 14" · [ Remove ]   (row links to the recipe)
footer note: If you don't open the site for about a week, Safari on iPhone may clear saved recipes. Opening the app from your Home Screen helps.
```
- Remove: a visible **Remove** button on each row (44 px). Swipe-to-remove is an extra, never the only way. Removing shows a toast "Removed {name}. **Undo**" that stays for at least 10 s and until dismissed.
- Saved recipes whose cache entry went missing show "Download again" when online ("This recipe needs a connection to open").

| State | Copy |
|---|---|
| Loading | Skeleton rows; status "Loading saved recipes" |
| Empty | "No saved recipes yet" / "Tap Save for offline on any recipe to keep it here, even without signal." / **Browse restaurants** |
| Error | "Couldn't open saved recipes" / "Your browser blocked storage for this site." / **Learn how** (opens How it works, offline section) |
| Offline | Not applicable as an error: it works offline by design. Banner copy "Saved recipes work offline." |
| Storage full | Toast on save: "Not enough space" / "Remove a saved recipe to make room." |

The iPhone note comes from `docs/02` section 2.2 (Safari deletes script-written storage after 7 days without interaction; Home Screen apps keep their own counter). Wording is mine, the fact is the doc's.

A11y: the list is a `<ul>`; row link name is the recipe name; Remove button name is "Remove {name}". Removing moves focus to the next row's link, or to the h1 if the list is now empty.

### 6.2 Offline fallback (`/offline.html`)

Shown when a page is not cached and there is no connection. Static HTML (no JS needed), same header and styles.
- h1: "You're offline"
- Body: "This page isn't saved on your phone. Recipes you've saved still work."
- Buttons: **Open Saved** (`/saved`), **Try again** (reloads).
- No tab bar JS dependency: plain links to `/`, `/saved`.

### 6.3 Install help

Shown only when not already installed (`display-mode: standalone` or `navigator.standalone`). At most once per 14 days after "Not now" (`pwa-installability`).

**Android / Chromium** (`<install>` or `beforeinstallprompt`): the Install card on Home and a footer link "Install app".
- Card: h2 "Install SoFlo Plates" / "Add it to your Home Screen to open it fast and cook offline." / **Install** · **Not now**
- After pressing Install, the browser shows its own prompt. If the user cancels: toast "No problem. You can install it from the footer any time."
- On success: toast "Installed. Open SoFlo Plates from your Home Screen."

**iPhone / iPad** (iOS and iPadOS, any browser since iOS 16.4; no install event exists): a bottom sheet.

```
┌───────────────────────────┐
│ ▬ (grabber)               │
│ Install SoFlo Plates      │   h2 (the sheet's name)
│ 1  Tap the Share button   │   our own share icon + the word "Share"
│ 2  Tap Add to Home Screen │
│ 3  Tap Add                │
│ [ Got it ]                │
└───────────────────────────┘
```
- Step lines: "1. Open the Share menu in your browser." · "2. Scroll down and tap Add to Home Screen." · "3. Tap Add." Under the steps: "In Safari the Share button is in the toolbar. Other browsers on iPhone put it in their menu." (Chrome, Edge, Firefox support it since iOS 16.4 per `docs/02`; their exact menu location is **unverified**, which is why the sentence is general.)
- Use our own Lucide `share` icon (`attribution-and-licensing`). **No SF Symbols and no Apple Share glyph.** The icon is `aria-hidden`; the word "Share" is the text.
- Dismiss: **Got it** (trailing, 44 px), Esc, and swipe down are extras. On an info-only sheet a single clear dismiss button is enough; this is a judgement against the HIG "provide an alternative to Done" (that rule is about editing sheets). "Got it" sets the 14-day snooze.
- Focus lands on the sheet's h2, returns to the trigger on close.
- Since iOS 26 a site added to the Home Screen opens as a web app by default (`docs/02`), so we need no manifest-specific wording.
- **Sign-in inside the installed iOS app** ("Continue with Google" may open Safari and not return to the app) is **unverified** (`docs/02` section 2.3). Until Kai's real-device test: the login page shows a one-line hint inside standalone iOS only: "If sign-in opens Safari, finish there." Remove it once tested.

### 6.4 Update toast

When a new service worker is waiting (every approved change redeploys the site, `docs/02` section 2.3, `docs/04` section 4.6):
- Toast: "New version available" / **Reload** · **Later**.
- `role="status"`, no auto-dismiss, does not steal focus, pauses while hovered or focused. Reload applies the update (`skipWaiting` then reload). "Later" hides it and it comes back on the next launch.
- In Kitchen mode: still shown, never auto-reloads. Reload is always the user's choice, and ingredient checks survive the reload.
- After an Approve in the console, the console's result message tells the user to expect this toast (section 11.7).

---

## 7. How it works (`/how-it-works`) full copy

**h1:** How it works

**Lead:** SoFlo Plates helps you cook a home version of South Florida's favorite dishes. Here is where everything comes from, in plain words.

(Each heading below is an `<h2>` with an id for deep links: `#picks`, `#labels`, `#offline`, `#privacy`, `#console`, `#signin`, `#credits`.)

**What this app does**
Pick a South Florida restaurant, see its signature dishes, and open a recipe you can cook at home. You don't need an account for any of that.

**Where the information comes from**
- *Restaurants and dishes* come from a list our team keeps by hand. For each restaurant and dish we save a link to where we found it (the restaurant's own menu or local press) and the date we last checked. We don't copy from review sites or delivery apps.
- *Recipes, photos and videos* come from TheMealDB, a free community recipe database. TheMealDB doesn't know about restaurants. We match each dish to the closest recipe we can find.
- These are home-cook versions inspired by the restaurant's dish. They are not the restaurant's own recipes. We're not affiliated with the restaurants listed.

**Today's pick and the next few days** (`#picks`)
Each day the app picks one dish to feature. We choose from signature dishes that have a home recipe (a close match or a similar dish). The pick comes from a daily draw that is the same for everyone: dishes our team ranks higher, and closer matches, come up more often, and the same dish isn't picked two days in a row. It changes at midnight Eastern time.
It is not a "most popular" list. TheMealDB has no popularity information, and we don't track what people cook, so we can't say what's trending. "Why this one" on the card lists the real reasons we chose it.

**The three labels** (`#labels`)
- **Signature dish #1, #2…** is our team's own ordering of a restaurant's best-known dishes, based on its menu and local press. It is not a rating.
- **Close match, Similar dish, No home recipe yet** says how near the recipe is to the restaurant's dish. We compare the names, the cuisine, the type of dish and the main ingredients.
  - *Close match:* a very similar name, cuisine and ingredients.
  - *Similar dish:* the same idea with some differences, so read the ingredients first.
  - *No home recipe yet:* we couldn't find a recipe close enough, so we show none instead of a wrong one.
- **Recipe completeness, for example 90/100** shows how complete the recipe page is: how many ingredients have amounts, whether there are clear steps, a photo, a video and a link to the original. It is not a rating and it doesn't tell you how a dish tastes.
We never call anything "top rated", because we have no ratings.

**Saving and offline** (`#offline`)
Tap **Save for offline** on a recipe and it stays on your phone with its photo, so you can cook with no signal. Recipes you open recently may also work offline for a while. Saved recipes live only in your browser. If you don't open the site for about a week, Safari on iPhone can clear them. Adding the app to your Home Screen and opening it now and then helps. You can always download a recipe again when you're online.
**Installing:** on Android, tap **Install**. On iPhone, open the Share menu and choose **Add to Home Screen**.

**Privacy** (`#privacy`)
- Browsing, searching and saving recipes needs no account and no sign-in.
- Saved recipes and ticked ingredients stay on your device.
- If you choose "Sort by distance" on the Restaurants page, our host estimates your area from your internet address for that one request. We use it to sort the list and we don't save it.
- If you press "Play video here" on a recipe, the video loads from YouTube's privacy-enhanced player, so YouTube can see your internet address. Nothing loads from YouTube until you press it. "Watch on YouTube" opens YouTube in a new tab.
- We don't run ads, and the app doesn't load trackers from other companies. Our host, Netlify, may keep ordinary server logs.
- *(Wording to be confirmed by the project lead and the security expert before launch.)*

**The Agent Console and Approve** (`#console`)
The team that builds this app uses a private tool called the Agent Console. In it, AI helpers (powered by Claude, from Anthropic) can suggest changes to the site, like fixing a word or adding a dish. A suggestion is only a draft. Nothing changes until a person reviews the exact changes and presses **Approve**. Approving publishes the change to the live site, so the console asks again before it does. There are files the helpers can never change, and the app checks that every time. Only the project lead can open the console. AI-written suggestions can be wrong, which is why a person reads each one first.

**Signing in** (`#signin`)
Sign-in is only for the team. It is handled by Supabase, a service that stores accounts and sends the emails. You can use an email and password or "Continue with Google". Console accounts also need a six-digit code from an authenticator app, which adds a second check. We never see your Google password. The recipe pages don't use Supabase at all, so they work even if sign-in is down.

**Credits and licences** (`#credits`)
Recipe data and imagery: TheMealDB (https://www.themealdb.com/). Each recipe links back to its TheMealDB page. Icons are open-licence or our own. We use your phone's own system font and no Apple fonts, symbols or logos. Not affiliated with the restaurants listed.

**Safety note**
Recipes aren't checked for allergies or diets. Read every ingredient, and follow the cooking times and temperatures on the recipe.
*(Note to builders: the recipe pages never invent times or temperatures. This sentence tells the cook to follow what the recipe says.)*

**Where to learn more:** links to **Resources** and **Guide**.

States: this is a static view. Loading: not applicable (bundled). Empty: not applicable. Error: not applicable (no data call). Offline: cached with the app shell; no banner needed beyond the shared one. A11y: headings in order h1, h2; lists are real lists; link text says where it goes; anchors scroll with `scroll-padding-top`.

---

## 8. Resources (`/resources`) full list and copy

**h1:** Resources
**Lead:** Every link this project relies on, grouped. External links open in a new tab.

**How the "check" column was decided.** "In repo" means the URL is written in this repository's `docs/`, `knowledge/` or `.claude/` files, where an agent recorded it as read on 2026-12-14 (file named). In this session only `themealdb.com` was reachable (`docs.netlify.com`, `docs.github.com`, `supabase.com`, `developers.google.com`, `developer.mozilla.org` and `mcp-api.netlify.app` all failed to resolve), so **I re-checked none of them live except TheMealDB's terms page**. Anything marked **unconfirmed** is not written in the repo, or the repo records it as "not fetched"; Ines must not ship it as is until someone with network access opens it. Supabase docs in the repo were read from the docs source on GitHub, not from supabase.com.

### 8.1 This project
| Title | URL | What it's for | Check |
|---|---|---|---|
| Project code on GitHub | https://github.com/AmberSol1225/End-of-Term-Project-ISM6427C | The repository | Given by the lead; also `docs/03` (`GITHUB_REPO`) |
| Step-by-step guide | `/guide/` (this site) | Setup to rollback | Section 9 of this doc |
| How it works | `/how-it-works` (this site) | Plain-language explainer | Section 7 |
| Vibe Coding API Directory | https://mcp-api.netlify.app/ | Where the team found TheMealDB | In repo: `docs/01` section 1.3 and Sources (read in full 2026-12-14) |

### 8.2 TheMealDB (recipes)
| Title | URL | For | Check |
|---|---|---|---|
| TheMealDB home | https://www.themealdb.com/ | The credit link on every recipe | In repo: `docs/01`; `.claude/skills/attribution-and-licensing` |
| Free Recipe API docs | https://www.themealdb.com/api.php | Endpoints, keys, images | In repo: `docs/01` (read in full) |
| API notes for AI agents | https://www.themealdb.com/AGENTS.md | Rules on lookups, attribution, safety wording | In repo: `docs/01`, `knowledge/mealdb-api-expert/docs/` |
| Terms of service | https://www.themealdb.com/terms_of_use.php | Allowed use | **Confirmed live today**: page titled "TheMealDB.com - Terms Of Service" loaded. Listed in `docs/01` as "still to check": someone should read it. |
| A recipe page | https://www.themealdb.com/meal/{idMeal} | Each recipe links to its page | In repo: `docs/01`, `attribution-and-licensing` (a pattern, not a fixed link; don't render it as a link here) |

### 8.3 Netlify (hosting, functions, storage)
| Title | URL | For | Check |
|---|---|---|---|
| Functions overview | https://docs.netlify.com/build/functions/overview/ | What Functions are | In repo: `docs/03` Sources |
| Functions API reference | https://docs.netlify.com/build/functions/api/ | Request/Response signature, config, rate limits | In repo: `docs/03`, `.claude/skills/netlify-functions` |
| Configuration for functions | https://docs.netlify.com/build/functions/configuration/ | 60 s and 15 min limits | In repo: `docs/03` |
| Background Functions | https://docs.netlify.com/build/functions/background-functions/ | Long agent jobs | In repo: `docs/03` |
| Netlify Blobs | https://docs.netlify.com/build/data-and-storage/netlify-blobs/ | Jobs, proposals, counters | In repo: `docs/03`, `.claude/skills/netlify-blobs` |
| File-based configuration (`netlify.toml`) | https://docs.netlify.com/build/configure-builds/file-based-configuration/ | `netlify.toml` keys | **Unconfirmed**: `docs/03` section 3.2 says "URL not confirmed this session" |
| Environment variables overview | https://docs.netlify.com/build/environment-variables/overview/ | Env vars on the Free plan | In repo: `docs/03`, `knowledge/netlify-engineer/docs/02` |
| Environment variables and functions | https://docs.netlify.com/build/functions/environment-variables/ | Reading env vars in functions | In repo: `docs/03` (read as a summary) |
| Custom headers | https://docs.netlify.com/manage/routing/headers/ | CSP and cache headers | In repo: `docs/03`, `knowledge/netlify-engineer/docs/04` |
| Rate limiting | https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/ | Per-route limits | In repo: `docs/03`, `docs/04` |
| Build hooks | https://docs.netlify.com/build/configure-builds/build-hooks/ | Forcing a rebuild | In repo: `docs/03` |
| Deploys and rollback | (no URL in the repo) | How to roll back | **Unconfirmed, not in repo.** `docs/03` section 3.6 says rollback is in the Netlify UI. Someone must find the official page. |

### 8.4 Supabase (sign-in and roles)
All read from the docs source on GitHub; canonical pages below (`docs/03`, `docs/04`, `docs/security-supabase-auth.md`).
| Title | URL | For |
|---|---|---|
| Password-based auth | https://supabase.com/docs/guides/auth/passwords | Sign up, log in, forgot password |
| Password security | https://supabase.com/docs/guides/auth/password-security | Minimum length, leaked-password check (Pro only) |
| Login with Google | https://supabase.com/docs/guides/auth/social-sign-in/auth-google | "Continue with Google". In repo: `docs/04` and `knowledge/supabase-auth-engineer/docs/05` (that note also writes `/social-login/auth-google`; the first spelling is the page's real path per the note). **Google-specific steps were not read**, so treat that page as unconfirmed. |
| PKCE flow | https://supabase.com/docs/guides/auth/sessions/pkce-flow | Why links must open in the same browser |
| Redirect URLs | https://supabase.com/docs/guides/auth/redirect-urls | Exact-entry allow-list |
| Row Level Security | https://supabase.com/docs/guides/database/postgres/row-level-security | Why users read only their own role |
| Managing user data | https://supabase.com/docs/guides/auth/managing-user-data | The `profiles` trigger |
| API keys | https://supabase.com/docs/guides/getting-started/api-keys | Publishable vs secret keys |
| JWTs / signing keys / claims | https://supabase.com/docs/guides/auth/jwts , https://supabase.com/docs/guides/auth/signing-keys , https://supabase.com/docs/guides/auth/jwt-fields | How functions verify sign-in |
| Sessions and signing out | https://supabase.com/docs/guides/auth/sessions , https://supabase.com/docs/guides/auth/signout | Session length and sign-out scope |
| Authenticator-app MFA (TOTP) | https://supabase.com/docs/guides/auth/auth-mfa/totp | The mandatory second check. **Not read by me**; named in `docs/04`. |
| Rate limits and custom SMTP | https://supabase.com/docs/guides/auth/rate-limits , https://supabase.com/docs/guides/auth/auth-smtp | Why the built-in email sender isn't enough |
| Production checklist | https://supabase.com/docs/guides/security/production-checklist | Settings review before launch |
| Rotate leaked keys | https://supabase.com/docs/guides/security/rotate-leaked-api-keys | What to do if a key leaks |

### 8.5 Google Identity
| Title | URL | For | Check |
|---|---|---|---|
| OAuth 2.0 for Google APIs | https://developers.google.com/identity/protocols/oauth2 | How Google sign-in works underneath | **Unconfirmed**: named in `knowledge/supabase-auth-engineer/docs/05` as "not fetched (blocked)". Google Cloud console steps come only from Supabase's page and are unverified against Google. |

### 8.6 Anthropic Claude API (the agents)
| Title | URL | Check |
|---|---|---|
| Messages API | https://platform.claude.com/docs/en/api/messages/create | In repo: `docs/04`, `.claude/skills/claude-api` |
| Models overview | https://platform.claude.com/docs/en/about-claude/models/overview | In repo: `docs/04` |
| Tool use | https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview | In repo: `docs/04` |
| Streaming | https://platform.claude.com/docs/en/build-with-claude/streaming | In repo: `docs/04` |
| Effort | https://platform.claude.com/docs/en/build-with-claude/effort | In repo: `docs/04` |
| Refusals and fallback | https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback | In repo: `docs/04` |
| Claude Code subagents | https://code.claude.com/docs/en/sub-agents | In repo: `docs/04`, `agent-definitions`; **not fetched** (unconfirmed) |

### 8.7 GitHub (commits from Approve)
| Title | URL | Check |
|---|---|---|
| REST: repository contents | https://docs.github.com/en/rest/repos/contents?apiVersion=2022-11-28 | In repo: `docs/04` (read in full) |
| REST: Git data (overview) | https://docs.github.com/en/rest/git | In repo: `docs/04`, `github-commit-pipeline`; "not re-fetched" |
| REST: Git references | https://docs.github.com/en/rest/git/refs?apiVersion=2022-11-28 | In repo: `knowledge/agent-console-engineer/docs/04` |
| REST: Git commits | https://docs.github.com/en/rest/git/commits?apiVersion=2022-11-28 | same |
| REST: Git trees | https://docs.github.com/en/rest/git/trees?apiVersion=2022-11-28 | same |
| REST: Git blobs | https://docs.github.com/en/rest/git/blobs | **Unconfirmed.** Used by the commit flow but not written in the repo; I wrote it from the pattern of the other Git data pages. Re-check before shipping. |
| Fine-grained personal access tokens | https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens | In repo: `docs/04`, `knowledge/security-expert/docs/05` |
| Organisation token policy | https://docs.github.com/en/organizations/managing-programmatic-access-to-your-organization/setting-a-personal-access-token-policy-for-your-organization | In repo: `docs/04` (search excerpt) |

### 8.8 PWA, offline and install
| Title | URL | Check |
|---|---|---|
| MDN: Making PWAs installable | https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable | In repo: `docs/02` (read in full) |
| MDN: `beforeinstallprompt` | https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeinstallprompt_event | In repo: `docs/02` |
| MDN: Service Worker API | https://developer.mozilla.org/docs/Web/API/Service_Worker_API | In repo: `knowledge/mobile-pwa-expert/docs/04` |
| MDN: Screen Wake Lock API | https://developer.mozilla.org/en-US/docs/Web/API/Screen_Wake_Lock_API | **Unconfirmed**: the repo only says "Screen Wake Lock API" (`apple-hig-ux`); the URL is from memory and the host was unreachable. |
| web.dev: Installation | https://web.dev/learn/pwa/installation | In repo: `knowledge/mobile-pwa-expert/docs/01`, `02` |
| web.dev: Installation prompt | https://web.dev/learn/pwa/installation-prompt | In repo: `knowledge/mobile-pwa-expert/docs/03` |
| web.dev: Service workers | https://web.dev/learn/pwa/service-workers | In repo: `knowledge/mobile-pwa-expert/docs/04` |
| web.dev: Service worker lifecycle | https://web.dev/articles/service-worker-lifecycle | same |
| WebKit: Web Push on iOS | https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/ | In repo: `docs/02` (search excerpt) |
| Capacitor: Progressive Web Apps | https://capacitorjs.com/docs/web/progressive-web-apps | In repo: `docs/02` (excerpt) |

### 8.9 Accessibility and design
| Title | URL | Check |
|---|---|---|
| WCAG 2.2 | https://www.w3.org/TR/WCAG22/ | In repo: `accessibility-wcag22`, `docs/05` (not fetched; cited from the standard) |
| What's new in WCAG 2.2 | https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/ | In repo: `docs/05` (not fetched) |
| Understanding 2.5.8 Target Size (Minimum) | https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html | In repo: `knowledge/ux-designer-apple-hig/docs/03` |
| Understanding 1.4.3 Contrast (Minimum) | https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html | In repo: `knowledge/ui-designer-apple-liquid-glass/docs/02` |
| Apple Human Interface Guidelines | https://developer.apple.com/design/human-interface-guidelines/ (and `/tab-bars`, `/sheets`, `/alerts`, `/loading`, `/accessibility`) | In repo: `apple-hig-ux`, `knowledge/ux-designer-apple-hig/docs/` |
| Playwright: accessibility testing | https://playwright.dev/docs/accessibility-testing | In repo: `docs/05` (excerpt) |

### 8.10 Research behind the labels
| Title | URL | Check |
|---|---|---|
| On the predictability of the popularity of online recipes (EPJ Data Science, 2018) | https://link.springer.com/article/10.1140/epjds/s13688-018-0149-5 | In repo: `docs/01` Sources (search excerpt) |

Resources page states: static, so loading and empty are not applicable; error not applicable; offline: shows from cache, and each external link, when tapped offline, is left to the browser (it will fail by itself, so the page adds one line under the lead when offline: "You're offline. These links open when you're back online."). A11y: groups are `<h2>` with `<ul>` or tables with real headers; each link's text names the destination (not "click here"); external links carry "(opens in a new tab)" in hidden text.

---

## 9. Guide (`/guide/`) full copy

A standalone static page (no router, no JS needed) so someone can read it even if the app is broken. It uses the same header and footer. It matches the README Otis is writing; **the README did not exist yet when I wrote this** (the root `README.md` is a two-line stub). So this page names **no commands and no build scripts**. Wherever a command is needed it points to the README section, which is the single source. If the README lists a command, copy it from there word for word, and do not add any.

Sources: `docs/06-build-plan.md` P1 steps 1 to 11, `docs/security-supabase-auth.md` section 3.4, `docs/03` sections 3.2, 3.3, 3.6, 4.6.

**h1:** Step-by-step guide
**Lead:** From an empty account to a live site you can change safely. About an hour the first time. You need accounts at GitHub, Netlify and Supabase (all free to start), and, for the console, an Anthropic account with the Claude API.

**Contents:** 1 Get the code · 2 Set up Supabase · 3 Deploy on Netlify · 4 Make yourself super_admin · 5 Use the Agent Console · 6 Approve a change · 7 Roll back

**Before you start**
- Never paste a Supabase secret key, a `service_role` key or any password into this project, GitHub or Netlify. This app only uses the Supabase project address and the **publishable** key, which are safe to share.
- Keep passwords in a password manager.

### 1. Get the code and run it
1. Open the project on GitHub: https://github.com/AmberSol1225/End-of-Term-Project-ISM6427C
2. Make your own copy (fork) or use the repository you were given.
3. To run it on your computer, follow the **"Local development"** section of the README (renamed in wave C, section 14.1 f). Use exactly the commands it lists.
Done when: the site opens on your computer and shows the restaurant list.

### 2. Set up Supabase (sign-in)
Supabase stores accounts and sends the sign-in emails. Menu names may have moved; use them as a guide.
1. **Create a project.** Make a free Supabase account, an organisation and a project. Pick a region in the US East, close to Netlify's default (Ohio). Save the database password in your password manager. The app never uses it.
2. **Copy two values.** In *Settings → API Keys* copy the **project URL** and the **publishable key** (it starts with `sb_publishable_`). Do **not** create or copy a secret key. When the app works, turn off the older `anon` and `service_role` keys.
3. **Signing keys.** In *Settings → JWT signing keys* check that an **asymmetric** key (ES256 is recommended) is in use. If not, follow "Migrate JWT secret" in Supabase's signing-keys guide.
4. **Web addresses.** In *Authentication → URL Configuration* set the Site URL to your Netlify address (you get it in step 3 below; come back and fill it in). Add exactly these redirect URLs and nothing else: `https://<your-site>.netlify.app/auth/callback.html` and `https://<your-site>.netlify.app/auth/reset.html`. Don't add wildcard (`**`) addresses.
5. **Email sign-in.** In *Authentication → Sign In / Providers → Email*, turn it on with **Confirm email** on and a minimum password length of 12. Turn **new sign-ups off** (invite-only) and invite your team from *Authentication → Users*. Turn anonymous sign-ins off. (`docs/security-supabase-auth.md` section 6 explains why.)
6. **Google (optional).** In the Google Cloud console create an OAuth client of type *Web application*. Set its redirect address to `https://<project-ref>.supabase.co/auth/v1/callback`. Paste the client ID and secret into *Authentication → Sign In / Providers → Google*. The Google secret lives **only** in Supabase. The Google-specific steps were not checked against Google; follow Supabase's page.
7. **Email delivery.** Supabase's built-in sender only emails your own team, sends at most 2 emails an hour, and isn't meant for real use. Set up **custom SMTP** in *Authentication → SMTP settings* with an email provider you choose. This can cost money, so it's your call. The SMTP password lives only in Supabase.
8. **Database.** Open *SQL Editor* and run the profiles SQL from `docs/security-supabase-auth.md` section 3.1 (open it from the repository, link below). Then run the checks listed there.
9. **Keep it awake.** Free Supabase projects can pause after a week with no use. Put a weekly reminder in your calendar.
Done when: you have a project address and a publishable key, and the profiles SQL ran without an error.
Link: https://github.com/AmberSol1225/End-of-Term-Project-ISM6427C/blob/main/docs/security-supabase-auth.md (derived from the repo address and the `main` branch; **unconfirmed** until someone opens it).

### 3. Deploy on Netlify
1. In Netlify choose **Add new project → Import from Git** and pick the repository. Netlify reads its settings from the file `netlify.toml` in the project, so leave the build command and folders as it fills them in. Don't change them here.
2. In *Site configuration → Environment variables* add these, **typing them in Netlify, never in a file**:
   - `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (the two values from step 2; not secret, but still set here)
   - `ANTHROPIC_API_KEY` (secret, for the Agent Console)
   - `GITHUB_TOKEN` (secret): a **fine-grained personal access token** for **this repository only** with **Contents: Read and write** and an expiry date, and **no** Workflows permission
   - `GITHUB_REPO` (`AmberSol1225/End-of-Term-Project-ISM6427C`) and `GITHUB_BRANCH` (`main`)
   - `INTERNAL_SECRET`: at least 32 random bytes, used for nothing else
   - Optional: `MEALDB_API_KEY` (default `1` is for learning projects), `CLAUDE_DAILY_TOKEN_BUDGET`, `MAX_APPROVALS_PER_DAY` (default 10)
   - Never add a Supabase secret key or `service_role` key.
3. Deploy. When it finishes, open `/api/config` on your site. It should show the Supabase address and publishable key and nothing else.
4. Go back to Supabase step 4 and enter your real Netlify address, then tell the person who maintains `netlify.toml` the project reference so the security rules allow exactly that address.
Done when: the site loads, restaurants appear, and `/api/config` answers.

### 4. Make yourself super_admin
Only the project lead does this, once, in Supabase's SQL editor. New accounts always start as `user` and nobody can change their own role.
1. Sign up in the app (or accept your invitation), click the link in the confirmation email, and sign in.
2. Set up the authenticator app when asked.
3. Follow `docs/security-supabase-auth.md` section 3.4 **step by step**: look up your account, promote it, then list everyone who has a role. In each query change **only** the email address between the quotes and keep the quotes.
4. "Success. No rows returned" means nothing changed. The section explains why.
5. Check: sign out and back in. **Agents** should now open the console.
If your own password doesn't work, or an authenticator already exists that you didn't set up, **stop**: someone may have registered your address first.
Done when: Agents opens the console after the authenticator code.

### 5. Use the Agent Console
1. Tap **Agents** and sign in. Enter your authenticator code.
2. Pick an agent. Each card shows its name, model and personality.
3. Use **Ask** for questions. The reply appears as it is written.
4. Use **Change** to ask for an edit. The agent works in the background and shows each step ("Read a file", "Drafted 2 file changes"). When it finishes you get a **proposal card**.
5. Agents can only propose. They can't publish.

### 6. Approve a change
1. Open the proposal card and tap **Review changes**. Read every file and every added (+) and removed (−) line.
2. If a file says **Blocked**, the console won't let you approve it. Ask the agent to change its proposal.
3. Tap **Approve…**. A box asks: "Publish {n} file changes to the live site?" and reminds you: "This commits to main and redeploys the live site."
4. Tap **Publish**. You'll see the commit number and a link to it.
5. Netlify rebuilds the site. When it's ready, people who have the app open see "New version available".
There is a daily limit on approvals (10 by default) because each one triggers a build.

### 7. Roll back
If a published change breaks the site:
1. In Netlify open your site's **Deploys** list and choose an earlier deploy that worked. Use its option to publish that deploy again (the button's exact name was not checked; look for "Publish deploy"). The old version is live in seconds.
2. **That doesn't undo the commit.** The bad commit is still on `main`, and the next build will fail or bring it back. In GitHub, revert the commit (a "Revert" on the commit page) so `main` is good again.
3. If a build fails, Netlify normally keeps the last good deploy live. That is expected behaviour, **not yet confirmed** (`docs/03` section 3.6).
4. Tell the team what happened, and ask the agent for a fixed proposal.
Done when: the site works again and `main` matches what's live.

**Where to get help:** README on GitHub, `docs/` in the repository, Resources.

States/a11y: static page; headings h1 then h2 per step; numbered steps are `<ol>`; code and key names in `<code>`; each step ends with a "Done when" paragraph; no screenshots without alt text; works offline from the shell cache. The page repeats the warning not to paste secrets, in text, near any step that mentions a key.

**Open points for Otis:** keep the README and this page aligned on step order (setup, Supabase, deploy, first super_admin, console, approve, rollback) and on the "Local development" heading name (README line 20 today). If you rename it, tell Ines.

---

## 10. Auth flows (task item 9)

Owner of the build: Mira. These pages are separate HTML documents (no router, no supabase-js on public pages). They share one layout: logo/wordmark (link to `/`), `<main>`, a single card, a footer line "Sign-in is only for the SoFlo Plates team. You don't need an account to browse recipes." No tab bar.

### 10.1 Rules for all auth forms

- Visible `<label>` on every field. No placeholder-as-label.
- `autocomplete`: `email` (`username` on login), `current-password`, `new-password`, `one-time-code`. `type="email"`, `inputmode` where fitting. Paste and password managers allowed. No CAPTCHA or puzzle (SC 3.3.8).
- Password field has a **Show password** toggle button (44 px, `aria-pressed`, label "Show password", state announced).
- Password rule text is visible before submit: "At least 12 characters. A passphrase works well." (D-c: 12, no composition rules.)
- Submit button label is the action ("Sign in"). While waiting: disabled, label "Signing in…", `aria-busy` on the form. Never both a spinner only.
- Errors: a summary at the top of the form. On a failed submit, focus moves to it (`tabindex="-1"`, no extra live role, so it's announced once by the focus move). Each field error is linked with `aria-describedby` and `aria-invalid="true"`. The word "Error" is never used as a title; the title says what happened.
- Never reveal whether an email has an account (login, register, forgot all stay neutral).
- Never log, display or store the password. The page title changes per page. `autofocus` is not used.
- Brand-new pages must work at 320 px and 200% text.

### 10.2 Login (`/auth/login.html`)

Purpose: sign in. h1: **Sign in**

```
h1 Sign in
[ Continue with Google ]            (text only until Google's button rules are checked)
─────── or ───────
Email                [__________]
Password             [__________] [Show]
[ Sign in ]
Forgot your password?  ·  Create an account
```
- Google button text: **Continue with Google**. Use Google's brand button rules for the "G" logo, which are Google's (their sign-in branding guidelines; **not read**: unconfirmed). Until a designer confirms them, the button has text only.
- "Create an account" links to register. Because sign-up is invite-only at launch (D-e), the link is shown but register explains (10.3).
- After success: call `/api/me`: super_admin goes to `/console` (or `/auth/mfa.html` first if the authenticator step is missing); everyone else goes to `/` with toast "You're signed in."
- iOS standalone only: hint "If sign-in opens Safari, finish there." (section 6.3).

| State | Copy |
|---|---|
| Loading (config fetch) | form disabled, status "Getting ready" |
| Wrong email or password, or unconfirmed email (one message for both; Supabase uses different codes, exact codes **unverified**) | **That email and password don't match** / "Check them and try again. If you just signed up, confirm your email first." / link **Forgot your password?** |
| Too many tries (Supabase 429, `over_request_rate_limit`) | **Too many tries** / "Wait a few minutes and try again." |
| Service down (503 `config_missing` or Supabase unreachable) | **Sign-in isn't available** / "Try again in a minute." / **Try again** |
| Offline | **You're offline** / "Sign-in needs a connection." / **Try again** (button disabled until online, reason visible) |
| Already signed in | Skip the form: "You're signed in as {email}" / **Open Agents** · **Sign out** |

### 10.3 Register (`/auth/register.html`)

h1: **Create an account**. Fields: Email, Password (with rule text), **Create account**. Link: "Already have an account? Sign in".
- Copy under h1: "Accounts are for the SoFlo Plates team. New accounts can't open the Agent Console until the project lead gives them access."
- Success (always the same neutral screen): h1 **Check your email** / "If that address can have an account, we sent a link to confirm it. Open the link on this device and in this browser." / **Back to sign in**.
- Sign-up closed (invite-only; Supabase `signup_disabled`, name **unverified**): **Sign-ups are closed right now** / "Ask the project lead for an invitation." / **Back to sign in**. Whether disabling sign-up also blocks first-time Google users is **unverified** (`docs/security-supabase-auth.md` D-e).
- Weak password (below 12): field error "Use at least 12 characters." (inline, not just colour.)
- Too many emails (`over_email_send_rate_limit`): **Too many emails sent** / "Wait an hour and try again."
- Offline, down: as login.

### 10.4 Forgot (`/auth/forgot.html`)

h1: **Reset your password**. Field: Email. Button: **Send reset link**. Link: "Back to sign in".
- Result (always, whether or not the account exists): h1 **Check your email** / "If that address has an account, we sent a link to reset the password. Open it on this device. It works once and expires after a while."
- Reset requests for the same person are limited to one a minute (Supabase): on 429: **Please wait a minute** / "You can ask for another link in 60 seconds." Do not reveal more.
- Button re-enabled after 60 s with a visible countdown text updated politely at 30 s and 5 s only (not every second).

### 10.5 Reset (`/auth/reset.html`)

h1: **Choose a new password**. Reached from the email link with a one-time code (PKCE). The page exchanges the code, then shows: New password, Confirm new password (two fields so a typo doesn't lock you out, both paste-able), rule text, **Save password**.
- `PASSWORD_RECOVERY` session only. No `next` parameter.
- Success: **Password changed** / "You're signed in." / **Continue**. (Go to `/` or `/console` by the 10.2 rule.) If the user's role needs the authenticator, go through `/auth/mfa.html`.
- Link failed or expired (code used twice, different browser): **This link didn't work** / "Reset links work once, and only in the browser where you asked for them. Ask for a new link on this device." / **Send a new link** (to `/auth/forgot.html`).
- Same as old password (`same_password`, name **unverified**): "Choose a password you haven't used here before."
- Mismatch: "The two passwords don't match."
- Weak: "Use at least 12 characters."

### 10.6 Callback (`/auth/callback.html`)

A transition page with no form. Handles the code from Google sign-in and from the email confirmation link.
- Working: h1 **Signing you in** + status "One moment…" (polite). No spinner-only; reduced motion safe.
- Success (email confirmed): **Email confirmed** / "You can sign in now." / **Continue**. (Auto-continue to `/` or `/console` after exchange; the visible Continue is a fallback after 3 s if no navigation happened.) Remove `?code=` from the address with `history.replaceState`.
- Failure (code reused, other browser, expired; PKCE): **We couldn't finish signing you in** / "Open the link on the device and browser where you started. If you're not sure, start again." / **Back to sign in**.
- Google denied or cancelled: **Google sign-in was cancelled** / "Nothing changed. You can try again or use your email." / **Back to sign in**.
- No `code` in the address: go to `/auth/login.html`.
- The page accepts no `next` and no `redirect` parameter.

### 10.7 Authenticator (TOTP), mandatory for the console (`/auth/mfa.html`)

Required for every console role (`aal2`, D-c). One page with two modes chosen by what the account has.

**Enrol** (no authenticator yet). h1: **Set up your authenticator app**
1. Text: "You need an authenticator app, like the one on your phone or in your password manager. It gives you a six-digit code each time you sign in to the Agent Console."
2. Step 1: "Scan this QR code with the app." The QR code `<img>` has `alt="QR code for your authenticator app. If you can't scan it, use the setup key below."`
3. Step 2: "Or type this setup key into the app." The key is real text in a `<code>` block (monospace, selectable, groups of 4) with a **Copy key** button (44 px; status "Key copied"). This is the non-visual alternative to the QR code (SC 1.1.1, 1.3.3 do not rely on the image).
4. Step 3: field "Six-digit code" (`inputmode="numeric"`, `autocomplete="one-time-code"`, `pattern="[0-9]{6}"`, single field, paste allowed, a visible hint "Digits only"). Button **Confirm and continue**.
5. The key is shown once on this page and is never stored by us or logged; the page says: "Keep this key private. Anyone who has it can make your codes." Do not put the key in the address or the console log.
- Wrong code (`mfa_verification_failed` / similar, name **unverified**): **That code didn't work** / "Codes change every 30 seconds. Check the time on your phone and try the next code." (30 s is the common TOTP period; the Supabase page was not read, so **unverified**: soften to "Codes change often.")
- Expired factor or other failure: **Couldn't set up the authenticator** / "Start again." / **Try again**.
- After success: go to `/console`.

**Challenge** (has an authenticator; session is `aal1`). h1: **Enter your code**
- Text: "Open your authenticator app and enter the six-digit code for SoFlo Plates."
- Field, button **Confirm** (loading "Checking…"), link **Sign out**.
- Wrong code: as above. Too many tries: **Too many tries** / "Wait a few minutes and try again."
- Lost authenticator: "Lost your authenticator app? Ask the project lead." (Recovery of a lost factor is a manual Supabase task; the exact steps are **not designed here** and I'm not inventing them: Mira/Vera decide.)
- Offline, down: as login.

A11y: the QR section has a heading; the page works with the QR image blocked; code field error linked via `aria-describedby`; focus after a wrong code goes to the error summary; countdown not shown.
Note on SC 3.3.8: a one-time code from an authenticator is a transcription step. Paste and `autocomplete="one-time-code"` are allowed so a password manager can fill it. Whether this fully meets the criterion without a further alternative is **unverified**; Prue to check the W3C page "Understanding 3.3.8".

### 10.8 Signed in but not allowed (`/console` after sign-in)

For role `user`, `admin` (CLAUDE.md: console is `super_admin` only), and 403 `forbidden_role` or `profile_mismatch`.
- h1 **You don't have access to the Agent Console**
- Body: "You're signed in, but this area is only for the project lead." (No email address, no role names, no hint about what the console contains.)
- Actions: **Back to home**, **Sign out**.
- No agent list, no counts, nothing requested from `/api/agents`.
- Focus moves to the h1. `role` is not exposed in the UI.

403 `no_profile`: **Your account isn't set up yet** / "Ask the project lead." / **Sign out**.

### 10.9 Console-gate errors (exact copy for every code in `docs/03` section 3.5)

I finalised the "Wren to finalise" column. The screen shows title (bold) + message + action. Messages are the server's `error` text, so Dax/Mira must return exactly these strings, and the UI maps `code`, not text, to the action.

| Status | `code` | Title | Message (the `error` string) | Action(s) |
|---|---|---|---|---|
| 401 | `auth_required` | Please sign in | Please sign in. | **Sign in** → `/auth/login.html` |
| 401 | `auth_invalid` | Your session has ended | Your session has ended. Please sign in again. | **Sign in** (after one silent refresh attempt by `authFetch`) |
| 403 | `no_profile` | Your account isn't set up yet | Your account isn't set up yet. Ask the project lead. | **Sign out** |
| 403 | `profile_mismatch` | You don't have access | You don't have access to the Agent Console. (same text as `forbidden_role` on purpose; the cause is a setup fault we don't show) | **Back to home** · **Sign out** |
| 403 | `forbidden_role` | You don't have access | You don't have access to the Agent Console. | **Back to home** · **Sign out** |
| 403 | `mfa_required` | One more step | Confirm your sign-in with your authenticator app. | **Enter code** → `/auth/mfa.html` |
| 503 | `auth_unavailable` | Sign-in isn't available | Sign-in service is unavailable. Try again in a minute. | **Try again** |
| 503 | `config_missing` (from `/api/config` only) | Sign-in isn't set up | Sign-in isn't set up yet. Try again later. | **Try again** |
| 429 | (Netlify rate limit, no code) | Too many requests | Too many requests. Wait a minute and try again. | **Try again** (after 60 s) |
| 403 | (origin or content-type check, S16, no code named) | That request was blocked | Reload the page and try again. | **Reload** |
| none | network failure | You're offline or the connection dropped | The Agent Console needs a connection. | **Try again** |

Handling rules: 401 `auth_invalid` first tries `refreshSession()` once, then retries, then shows the row above. The user sees the row only after that retry fails. A 403 never says which role the user has. "Sign out" in these screens signs out this device.

### 10.10 Sign out

- Where: console header menu ("Account"), the no-access screens, the authenticator challenge. Button **Sign out**. A second action in the Account sheet: **Sign out everywhere**.
- `supabase.auth.signOut()` defaults to scope `global` (`docs/03` section 3.7). The supabase knowledge note says apps usually want `local` for a plain "Sign out". **Mira decides** which scope each button uses. My spec: "Sign out" = this device only, "Sign out everywhere" = every device, and the sheet says which is which. The `scope` option name is **unverified** (`docs/security-supabase-auth.md` R6).
- After sign-out: go to `/`, status "You're signed out." Clear any console state on screen. No confirmation dialog (sign-out is common and recoverable).
- Console views must drop their cached data on sign-out (service worker never cached them anyway).

---

## 11. Agent Console (task item 10)

Only reachable by `super_admin` with `aal2`. No tab bar on the review page; the Agents tab is the way in. The console is team-only, so its copy can be more technical than the public app, but it keeps the same plain tone. `lang="en"` throughout.

### 11.1 Agents list (`/console`)

**Purpose.** Pick who to talk to. **h1** "Agents". Header actions: **Account** (sheet: signed-in email, Sign out, Sign out everywhere).

```
h1 Agents
"Pick an agent to ask a question or request a change."
[ card ] [ card ] ...      (single column on phone, 2-3 columns on desktop)
 card:
   Wren                          (persona name, h2)
   UX designer
   Model: Sonnet (claude-sonnet-5-5)
   "Curious and plain-spoken. Asks what someone in a parking lot, one-handed, needs right now."
   Reads: knowledge/ux-designer-apple-hig/  · 7 files   [ Show files ▾ ]
   [ Open chat ]
```

Fields per agent and where they come from:

| Card field | Source | Status |
|---|---|---|
| Name (h2) and role line | `name` and the first words of `description` from `GET /api/agents` (`{slug, name, model, description}`) | The persona name ("Wren") is not a separate field today; `name` is the slug. **Needs a contract change**: add `persona` (display name) and `role` so we don't parse text. Fallback: humanise the slug ("UX designer apple hig"). |
| Model | `model`, resolved by the function to an API id | Show the family word big and the id small: "Sonnet · claude-sonnet-5-5". The ids are written in `docs/04` section 4.2. |
| Personality | `description` (and the first paragraph of the body preview per `docs/04`) | `docs/04` says the list returns only `{slug, name, model, description}`. A one-line personality sentence is the part of `description`. |
| Knowledge list | `knowledge/<slug>/docs/*` and `examples/*` file titles (names only, never contents) | **Not in the API contract today, and `knowledge/**` is not in `included_files`** (`docs/03` sketch bundles only `.claude/agents/**` and `data/**`). **Needs Dax and Otis**: return `knowledge: [{title, kind}]` (titles only). Fallback while missing: show only "Reads: knowledge/{slug}/" derived from the slug, no file list, and no count. |

- The list is ordered with the orchestrator first, then alphabetically. Every card is the same height at one font size (long personalities clamp to 3 lines, with the full text in the chat screen's "About this agent" panel).
- "Show files" is a disclosure (`aria-expanded`), listing file titles in a `<ul>`. Titles only.

| State | Copy |
|---|---|
| Loading | 4 agent-card skeletons; status "Loading agents" (shown only after the role check passed) |
| Empty | "No agents found" / "The agent files may be missing from this build. Tell the project lead." / **Try again** |
| Error | "Couldn't load agents" / "Check your connection and try again." / **Try again**. Gate codes use the table in 10.9. |
| Offline | "The Agent Console needs a connection" / "Agents can't be used offline. The rest of the app still works." / **Open Saved** (the tab stays) |

### 11.2 Chat (`/console/agents/:slug`)

**Purpose.** Talk to one agent. Two ways to use it, kept visibly separate:
- **Ask:** a normal streamed chat reply (`POST /api/agents/:slug/chat`, up to about 50 s).
- **Change:** start a background job that can read files and draft a proposal (`POST /api/agents/:slug/jobs`).

```
‹ Agents                         [ About this agent ]
h1  Chat with Wren
 ┌ message list (role="log") ─────────────────┐
 │ You:   Make the header teal                │
 │ Wren:  Sure. …(streams in)                 │
 │   ⋯ typing                                  │
 │ Job card: "Reading files" steps …          │
 │ Proposal card: …  [ Review changes ]       │
 └─────────────────────────────────────────────┘
 Mode:  ( Ask ) ( Change )                     (segmented control)
 [ Message                              ] [ Send ]
 hint: "Ask: quick answers. Change: the agent drafts an edit you review. Nothing is published until you approve."
```

Copy:
| Element | Copy |
|---|---|
| Composer label | Message to {name} |
| Placeholder (Ask) | Ask {name} a question |
| Placeholder (Change) | Describe the change you want |
| Send button | Send (Ask) · Request change (Change) |
| Stop button (while streaming) | Stop |
| Typing indicator | {name} is writing… |
| Disclaimer line | AI replies can be wrong. Check anything important. |

Behaviour:
- **Streaming.** Tokens append to the last bubble. The message list is `role="log"` with `aria-live="off"` while tokens stream, and when the reply is done a visually hidden polite region says "{name} replied." followed by the first 200 characters, not every token (`accessibility-wcag22`). The typing indicator is announced politely once.
- **Stop** aborts the browser's stream (AbortController). The bubble ends with "(stopped)".
- **Truncated** (server closed with `truncated: true` near 50 s): the bubble ends with "This reply stopped early (time limit)." and the button **Continue**.
- **Tool activity** (Change mode, from the job's progress lines, polled every 2 s and backing off to 5 s): a job card with a list of steps, newest last. Lines are the server's short phrases ("Read public/sw.js", "Drafted 2 file changes"). The total number of steps isn't known, so show "Step 4" with an indeterminate indicator, not "4 of 9" (unless the server adds a total later). The card has `role="status"` text "Working: {latest line}" updated at most every 5 s; the full list is in a `<ol>` the user can open.
- **Job states:** queued ("Waiting to start"), running ("Working"), paused ("Paused at the time limit. **Continue**"), done ("Finished"), error ("Stopped with a problem. **Try again**").
- **Proposal card** appears in the log when a job finishes with a `proposalId`:
  ```
  Proposed change · Pending
  {summary, one sentence from the agent}
  {n} files · +14 −3
  [ Review changes ]
  ```
  No Approve button on the card. Approving happens only on the review page, so nobody approves from a summary.

| State | Copy |
|---|---|
| Loading (opening the chat) | Header skeleton; composer disabled; status "Opening chat" |
| Empty (no messages) | Prompt copy: "Ask {name} for a change, or a question." / Three tappable examples: "What could you improve on the home page?" · "Add a dish to Example Café" · "Explain how Today's pick works" |
| Error (a reply failed) | Inline in the log: "{name} couldn't answer" / "Your message was kept. Try sending it again." / **Try again** |
| Error (daily Claude budget used; the server must send a code, **name unverified**) | "The daily limit for agent replies is used up" / "Try again tomorrow." (no action; Send disabled with the reason visible next to it) |
| Offline | Composer disabled with the reason shown: "You're offline. Agents need a connection." Existing messages stay readable. |
| Session ends mid-chat | The 401 `auth_invalid` row in 10.9; the typed text stays in the box (kept in memory only for this view). |

A11y: the log has an accessible name ("Conversation with {name}"). The segmented control is two real radio buttons in a `fieldset` with legend "What do you want to do?". Send and Stop are real buttons with names. Enter sends and Shift+Enter makes a newline **only** on desktop; on a phone Enter makes a newline and the Send button sends (so the one-handed user doesn't send by accident). Mention this key rule in a hint: "Press Send to send." on phone widths. Message timestamps are `<time>`. Each bubble states the speaker in text ("You" or the agent's name), not colour only.

### 11.3 Proposal review (`/console/proposals/:id`) full page

**Purpose.** Read exactly what will change before anything is published. **h1** = the proposal title (the agent's summary, trimmed to one line). Not a sheet: it's a complex multi-file task (`knowledge/ux-designer-apple-hig/docs/01`).

```
‹ Back to chat
h1  Update Example Café dish list
Proposed by Wren · Sonnet · {date, time}
Status: Pending                                  (text, not colour only)
2 files · +14 −3
── Files ───────────────────────────────────────
 ✔ data/restaurants.json        Allowed   +12 −3
 ✔ docs/menu-notes.md           Allowed   +2  −0
 ✖ netlify/functions/me.mts     Blocked   This path can't be changed from the console.
── Changes ─────────────────────────────────────
 data/restaurants.json   (h2 per file, collapsible, first file open)
  @@ line numbers
  12   "name": "Example Café",
 −13   "rank": 2,
 +13   "rank": 1,
── sticky bottom bar ───────────────────────────
 [ Reject ]                              [ Approve… ]
 reason line (when disabled): "Approve is off because 1 file is blocked."
```

Rules:
- Each file's diff is real text: lines are `<span>`s inside `<pre><code>`, with a **+ or −** marker as text in its own column **and** colour. Screen readers read "added" and "removed" via visually hidden prefixes ("Added:" / "Removed:"), so the diff reads without colour or sight. Unchanged lines have no marker. Line numbers are `aria-hidden` (decorative) unless the diff is read line by line.
- Long diffs: each file is a `<details>`; very long lines wrap (no horizontal-only scroll; the user can toggle "Wrap lines").
- Blocked files: show "Blocked" with text, never colour only. If any file is blocked or fails the secret scan, **Approve is not shown at all** (replaced by the reason text), per `knowledge/ux-designer-apple-hig/docs/04`. Reject stays.
- New files show "New file"; deleted files "Deleted file".
- The page repeats the stakes in one line above the buttons: "Approving publishes these changes to the live site."
- Status values to show (from the proposal states): Pending, Publishing, Published, Rejected, Out of date (stale).

| State | Copy |
|---|---|
| Loading | h1 skeleton, 2 file rows, 1 diff block. Status "Loading the proposal". |
| Empty | Not applicable to the page; a proposal with no files can't exist. If the server returns none: "This proposal has no changes" / "There's nothing to approve." / **Back to chat** |
| Error | "Couldn't load this proposal" / "Check your connection and try again." / **Try again** |
| Not found | "We can't find that proposal" / "It may be from an older session." / **Back to chat** |
| Offline | "The Agent Console needs a connection" (as 11.1) |
| Stale | See 11.6. |

### 11.4 Approve and Reject: the confirm steps

**Approve…** (ellipsis because another step follows) opens a native `<dialog>` alert, exactly per `knowledge/ux-designer-apple-hig/docs/04-console-approve-flow.md` and the prototype in `examples/approve-dialog.html`.

| Part | Copy |
|---|---|
| Title (h2, focus lands here, `tabindex="-1"`) | Publish {n} file changes to the live site? |
| Message | This commits to main and redeploys the live site. Undoing it means rolling back in Netlify. {k} of {cap} approvals left today. |
| Buttons | **Cancel** (leading) · **Publish** (trailing) |

- This satisfies the requested sentence "This commits to main and redeploys the live site" word for word. The knowledge example's "in about a minute" is dropped on purpose: Netlify build time is **unverified** (`docs/03` section 3.6), so I make no time promise.
- **No default button.** Focus starts on the title, so pressing Enter does nothing until a button is focused. Esc cancels. Focus returns to **Approve…**. Cancel and Publish are at least 44x44 px with at least 8 px between (the example measured 12 px).
- Not the destructive style: publishing is deliberate.
- `{k} of {cap} approvals left today` needs the server to send the count. **Not in the contract today** (`docs/03` section 3.5 lists `{status, commitSha?, commitUrl?}` for approve and a diff payload for the proposal). **Needs Dax:** include `approvalsLeftToday` and `approvalsCap` in `GET /api/proposals/:id`. Fallback while missing: "This commits to main and redeploys the live site. Undoing it means rolling back in Netlify." (no count).
- Pressing **Publish** disables both buttons, sets `aria-busy`, and closes the dialog only when the server answers; the review page shows "Publishing…" (polite status). A double press cannot send two requests (the server is idempotent, `onlyIfMatch`).

**Reject** opens a lighter alert:
| Part | Copy |
|---|---|
| Title | Reject this proposal? |
| Message | Nothing is published. You can ask the agent for a new one in chat. |
| Buttons | **Cancel** · **Reject** |

(No default button either. After Reject: status "Proposal rejected." and the page switches to its Rejected state with **Back to chat**.)

### 11.5 Success (the result replaces the alert)

On the review page and on the proposal card, inline, in the polite status region:
- "Published · commit {abc1234} · deploying" with a link **View commit {abc1234}** (opens `commitUrl` on GitHub in a new tab, "opens in a new tab" in hidden text).
- Second line: "The site is redeploying. People with the app open will see "New version available" when it's ready."
- The buttons become: **Back to chat** only. Approve and Reject are gone (the proposal is no longer pending).
- Status text is not colour-only (a check icon with a text label).
- We can't tell the user when the Netlify deploy has finished (no deploy status route in the contract; **a gap**). The status copy says "deploying", not "live". The user can reload the public site to check.

### 11.6 Failure, stale and limit states

| Situation | Where | Copy | Actions |
|---|---|---|---|
| Stale (`baseSha` mismatch; status `stale`) | Review page, replaces the Approve area | **Out of date** / "Not published: main changed since this proposal. Ask the agent to redo it." | **Back to chat** · Reject stays |
| Daily approval limit (cap, D3, default 10) | Next to the disabled Approve | "Daily limit reached (10). Try tomorrow." Approve is `aria-disabled` and the reason is linked by `aria-describedby` (a disabled button without its reason fails the HIG states rule) | none |
| Blocked path or failed secret scan (server re-check at approve time) | Review page | **Not published** / "One file isn't allowed. Nothing was changed." For a secret hit: "A file looks like it contains a secret. Nothing was changed." The actual content is **never** echoed. | **Back to chat** |
| Server error during commit (the proposal goes back to pending, nothing half-committed, `docs/04` section 4.6 step 6) | Review page | **Couldn't publish** / "Nothing was changed. Try again." | **Try again** |
| Already approved (double click, two tabs) | Review page | "Already published" / "This proposal was approved a moment ago." | **View commit** |
| Session ended while reviewing | any | the 401 row in 10.9; the page stays readable, buttons disabled | **Sign in** |
| Role lost while reviewing (403 on approve) | any | the 403 `forbidden_role` row; Approve removed | **Back to home** |
| Offline | any | "You're offline" / "Approve needs a connection. Nothing was changed." | **Try again** |

All of these use plain words and never show status codes, URLs or keys.

### 11.7 Console accessibility checklist (for my wave C review)

- The Approve alert test in `knowledge/ux-designer-apple-hig/examples/02-approve-dialog-check.mjs` is the template for Prue: focus on the title, Enter ignored, buttons at least 44 px, gap at least 8 px, order Cancel then Publish, Esc returns focus to Approve…, result in `role="status"`. **Wait for the outcome, not just for the dialog to hide** (the race noted in that example's README).
- `<dialog>` with `showModal()` for both alerts; backgrounds are inert.
- Streamed text is not announced per token; one hidden live message at the end.
- Diff: text markers, hidden "Added/Removed" prefixes, wrap option, keyboard-reachable collapsibles.
- Every button and link in the console has a 44 px target; none less than 24 px.
- Focus is never hidden by the sticky Approve/Reject bar (`scroll-padding-bottom`).
- The proposal status is conveyed by text.
- Reduced motion: no animated typing dots; replace with static "…" text.

### 11.8 Sign out (console)

**Account** sheet: "Signed in as {email}" / **Sign out** / **Sign out everywhere** / **Done**. The email comes from `/api/me` (`{id, email, role}`), shown only here, never in the page header (shoulder-surfing in a parking lot).

---

## 12. Screen and state matrix (quick check)

| Screen | Loading | Empty | Error | Offline |
|---|---|---|---|---|
| Home | skeletons | per section | per section | cached + banner |
| Restaurants | skeleton rows | no match / no data | Try again | cached + banner |
| Search | skeleton rows | nothing found | Try again | restaurant results + notice |
| Restaurant | skeleton cards | no dishes / unknown slug | Try again | cached |
| Recipe | skeleton | not found | Try again + Open Saved | saved: full; not saved: explain |
| Saved | skeleton rows | no saved recipes | storage blocked | works offline |
| How it works, Resources, Guide | static | n/a | n/a | cached |
| Offline fallback | static | n/a | n/a | it is the offline state |
| Login, register, forgot, reset, callback, MFA | disabled form + status | n/a | per 10.x | needs connection message |
| Agents list | skeletons | no agents found | Try again | needs connection |
| Chat | opening skeleton | examples prompt | per reply | composer off + reason |
| Proposal review | skeleton | no changes | Try again | needs connection |

## 13. Verification and honesty notes

- **Not run:** I have no shell, so `01-copy-and-states-lint.mjs` was not run on this copy. I hand-checked: no "Error"/"OK/Yes/No" titles, action labels of one or two words, a button titled exactly "Cancel", no default button on Publish, no status codes or URLs in error and loading copy. Prue should extract these tables into a `screen-states.json` and run the lint in wave C.
- **Not re-checked live:** every URL in section 8 except TheMealDB's terms page, because the session network blocks the other hosts. The "Check" column says where each came from.
- **Unverified platform facts** (marked inline): Supabase MFA method names and error code names; the Netlify "Publish deploy" button name; Screen Wake Lock support and its MDN URL; share-menu location in non-Safari iOS browsers; Google sign-in inside an installed iOS app; the exact wording for SC 3.3.8 with TOTP; Google's branding rules for the sign-in button.
- Sources behind the HIG claims: `knowledge/ux-designer-apple-hig/docs/01` to `04` (Apple HIG Tab bars, Sheets, Loading, Alerts, Accessibility; WCAG 2.5.8). Those notes were read on 2026-12-14 by the knowledge author; I did not fetch the live Apple pages (Apple's hosts were not reachable).
- Differences from the knowledge notes: the older nav map (Recipes and Fridge tabs, password-gated console) in `docs/01` of my folder, and the "in about a minute" in the Approve message. I followed the project docs and CLAUDE.md, as flagged above.
- Review: I will check each built screen against this spec and against `accessibility-wcag22` in wave C. (Done: section 14.)

---

## 14. Wave C review (Wren, 2026-12-14)

Method: I read the built code and compared it with this spec. I have no shell, so I ran **nothing**: no axe, no browser, no `01-copy-and-states-lint.mjs`. Every finding below comes from reading `public/index.html`, `public/js/views/*.js`, `public/js/ui.js`, `app.js`, `router.js`, `dom.js`, `public/css/*.css`, `public/how-it-works`, `resources`, `guide`, `public/auth/*.html`, `public/js/auth-pages.js`, plus `netlify/lib/picks.ts`, `netlify/functions/restaurants.mts`, `netlify/lib/limits.ts` and `netlify.toml` for facts the copy depends on. Lead decisions kept as they are: five tabs, and the name "Agents".

### 14.1 Sign-offs

| | Deviation | Decision | Condition |
|---|---|---|---|
| a | Today's pick is a weighted seeded daily draw that includes "Similar dish" (0.50 or more) | **Accepted** | The hero chip must show "Similar dish" when it applies (it does: `pick.scores.match.label`). Copy must say "ranked higher and closer matches come up more often" and must not say "every dish gets a turn". "Why this one" needs the real reason, "Picked by today's draw". "Never appears two days in a row" is softened to "isn't picked two days in a row" because `picks.ts` says a failed recipe lookup can repeat a dish. Final strings are in 14.2. The reason "Close match to the restaurant's version" is **not** accepted (we can't know the restaurant's version; the lint bans "the restaurant's recipe"). |
| b | "Sort by distance" uses an IP-derived location | **Accepted, with changes** | The explanation sentence is accepted word for word. "Use my location" is wrong now (nothing asks for the device location), so it becomes "Sort the list". "Location is off" is wrong, so it becomes "We couldn't tell where you are." The distance is never displayed today (`restaurantRow` ignores its second argument) and, once shown, must be rounded and prefixed "About" because an IP estimate is rough. The privacy bullet on How it works matches. |
| c | "Play video here" (youtube-nocookie, on tap) plus "Watch on YouTube", plus a Privacy bullet | **Accepted, with changes** | Focus is lost when the Play button hides itself: move focus into the player. The privacy bullet must say YouTube can see the internet address once you press play. CSP: `frame-src https://www.youtube-nocookie.com` is already in `netlify.toml`. |
| d | Recipe h1 is plain text, TheMealDB link in the credit line | **Accepted** | Better than my spec: focus lands on the h1 on every view change, and a link inside it would show a focus ring on a heading. The credit line must stay ("View {meal} on TheMealDB", plus the sentence with "TheMealDB" linked). |
| e | Dish photos use `alt=""` next to a printed name | **Accepted** | Rule: `alt=""` when a printed name is next to the photo (cards, rows, thumbnails). The recipe hero and the Home hero keep `alt` = the meal name. |
| f | README heading "Local development"; Guide links to it | **Accepted** | Checked: `README.md` line 20 is `## Local development`; the Guide link `#local-development` matches. The spec is updated. |
| g | Mira's fallback strings and busy labels | **Accepted, 2 changed** | "Enter your password.", "Enter the six digits from your app." and "Select the key and copy it." accepted. Busy labels accepted: "Signing in…", "Creating account…", "Sending…", "Saving…", "Checking…". **Changed:** "Enter your email address." is also shown for a malformed address, so it becomes "Enter your email address, like name@example.com." **Changed:** "We sent another link." claims a link was sent, which breaks the neutral rule, so it becomes "If that address has an account, we sent another link." |
| h | Dax: `agent_budget_used`, `too_many_jobs` | **Accepted, with a UI change** | Server strings accepted exactly. `agent_budget_used` renders as title "The daily limit for agent replies is used up" plus body "Try again tomorrow." (as specified in 11.2). `too_many_jobs` is shown today under the title "{name} couldn't answer" with a **Try again** button, which is wrong (it fails again at once). New title and no retry button, see 14.2. The server text hard-codes "Two", so it must change if the cap changes. |

### 14.2 Needs: exact code changes

Nothing below was applied; I may edit only this file.

**Ines (`public/`)**

1. `public/js/views/restaurant.js`: the back link sits below the h1 (DOM order), but the spec and the HIG put it first (top-left).
   Current: `ctx.root.append(backLink("/restaurants", "Restaurants"), host);`
   New: `ctx.root.prepend(backLink("/restaurants", "Restaurants")); ctx.root.append(host);`
2. `public/js/views/recipe.js`, the "Play video here" click handler (focus is lost when the button hides).
   Current: `videoBox.replaceChildren(h("iframe", { ...same attributes... })); b.hidden = true;`
   New: `const frame = h("iframe", { ...same attributes... }); videoBox.replaceChildren(frame); b.hidden = true; frame.focus();`
3. `public/css/pages.css`, SC 2.4.11 on the recipe page. The sticky `.recipe-bar` sits 80 px above the bottom and is 60 to 112 px tall, but `scroll-padding-bottom` is only about 88 px, so a focused ingredient checkbox can be scrolled to a spot **entirely behind the bar**. Add:
   `html:has(.recipe-bar) { scroll-padding-bottom: calc(var(--tabbar-h) + env(safe-area-inset-bottom) + var(--space-4) + 7.5rem + var(--space-4)); }`
   `@media (min-width: 900px) { html:has(.recipe-bar) { scroll-padding-bottom: calc(env(safe-area-inset-bottom) + var(--space-4) + 7.5rem + var(--space-4)); } }`
   `.recipe-bar .btn { padding-inline: var(--space-3); }`
4. `public/js/views/common.js`, `saveButton` (see 5.5 correction): delete `"aria-pressed": "false"` from the `h("button", …)` call; in `paint` replace `btn.setAttribute("aria-pressed", saved ? "true" : "false");` with `btn.dataset.saved = saved ? "1" : "";`; in the click handler replace `btn.getAttribute("aria-pressed") === "true"` with `btn.dataset.saved === "1"`. The label strings stay "Save for offline" and "Saved. Remove".
5. Sort by distance, `public/js/views/restaurants.js` and `public/js/views/home.js`:
   - Current button text `Use my location`. New: `Sort the list`.
   - Current `announce("Location is off. The list stays in county order.")`. New: `announce("We couldn't tell where you are. The list stays in county order.")`.
   - After `panel.hidden = true; btn.setAttribute("aria-expanded", "false");` in the Use button handler, add `btn.focus();` (focus is lost today).
   - Current `const miles = (km) => \`${(km * KM_TO_MI).toFixed(1)} mi\`;`. New: `const miles = (km) => \`About ${Math.max(1, Math.round(km * KM_TO_MI))} mi\`;`
   - `restaurantRow(r)` in `home.js` ignores the distance that `restaurants.js` passes. New signature `restaurantRow(r, distance = "")` and `const meta = [r.cuisine, r.city, distance].filter(Boolean).join(" · ");`
   - When `nearby` is true, `paint()` draws one flat `<ul>` under an h2 with text `Nearest first` (county grouping scrambles a distance sort) and a caption `Distances are rough. They come from an estimate of your area.`
6. `public/js/ui.js`, `toast()`: a toast with actions has no Dismiss button and never closes (Undo toasts pile up; the spec says at least 10 s and dismissible).
   Current: `if (!actions.length) el.append(h("button", … "aria-label": "Dismiss" …));` and `if (!sticky && !actions.length) { timer = setTimeout(close, 8000); … }`
   New: add the Dismiss button when `!actions.length || !sticky`; and `if (!sticky) { timer = setTimeout(close, actions.length ? 12000 : 8000); …same pause listeners… }`. The "New version available" toast stays sticky, and "Later" is its dismiss.
7. `public/js/views/common.js`, `saveButton` failure path: the same text is sent to `announce()` **and** to a toast inside a `role="status"` region, so it is read twice. Remove the `announce(...)` call on that path only.
8. `public/js/views/home.js` hero: current `nameEl("h2", "hero-title", …)`. New: `nameEl("h3", "hero-title", …)` (it sits under the h2 "Today's pick"; the day cards already use h3). Same for `stateBlock` inside a section: add an optional `level` argument (default 2, pass 3 inside Home sections).
9. `public/js/views/home.js` caption.
   Current: `We pick one signature dish a day from those with a home recipe, using a fixed daily draw. It isn't based on popularity, because TheMealDB doesn't have any. `
   New: `We pick one signature dish a day from those with a home recipe. Dishes our team ranks higher and closer matches come up more often. It isn't based on popularity, because TheMealDB doesn't have any. `
10. `public/how-it-works/index.html`, `#picks`, first paragraph.
    Current: `The choice is a fixed daily draw: dishes with a better signature rank and a closer match come up more often, and the same dish never appears two days in a row. Everyone sees the same pick on the same day, and it changes at midnight Eastern time.`
    New: `The pick comes from a daily draw that is the same for everyone: dishes our team ranks higher, and closer matches, come up more often, and the same dish isn't picked two days in a row. It changes at midnight Eastern time.`
11. `public/how-it-works/index.html`, `#privacy`, the video bullet.
    Current: `If you press "Play video here" on a recipe, the video loads from YouTube's privacy-enhanced player. Nothing loads from YouTube until you do.`
    New: `If you press "Play video here" on a recipe, the video loads from YouTube's privacy-enhanced player, so YouTube can see your internet address. Nothing loads from YouTube until you press it. "Watch on YouTube" opens YouTube in a new tab.`
12. `public/guide/index.html`, step 6 "Done when".
    Current: `you see the commit link and, a minute or two later, the change is live.`
    New: `you see the commit link and, when Netlify finishes building, the change is live.` (Netlify build time is unverified, `docs/03` section 3.6.)
13. Lower priority, do when convenient: (a) lists with `list-style: none` (`.list`, `.ingredients`, `.recipe-steps`, `.dish-grid`, `.footer-links`) lose list semantics in Safari with VoiceOver unless they carry `role="list"`; add it, at least on `ol.recipe-steps` and `ol.dish-grid` where order matters (from memory, **unverified** here). (b) Two `role="search"` landmarks can show at 1280 px and wider (header and Search page): give them `aria-label="Site search"` and `aria-label="Search page"`. (c) The Days scroller repeats the section name: change `aria-label: "Next few days"` to `"Next few days, scrolling list"`. (d) Resources `#offline-links`: wrap in a `<div role="status">` that stays in the page, or the offline note is not announced (4.1.3). (e) Dish card link name is only the dish name; optional hidden suffix `, signature dish {n}, {match label}`.

**Basil (`netlify/lib/picks.ts`, `buildReasons`)**
- Current `"Close match to the restaurant's version"`. New `"Close match for this dish"`.
- Current `"Similar to the restaurant's version"`. New `"A similar dish, so read the ingredients first"`.
- Add as the last item: `"Picked by today's draw"`.
- Keep "Complete recipe with video", "Complete recipe", "Includes a video", "{Cuisine} cuisine" and "Signature dish #n at {Restaurant}" as they are. Update any unit test that asserts the old strings.

**Mira (`public/js/auth-pages.js`)**
- `FIELD.email_missing`: current `"Enter your email address."`. New `"Enter your email address, like name@example.com."`
- Resend message in `forgotPage`: current `"We sent another link."`. New `"If that address has an account, we sent another link."`
- Terminal states are never announced because focus is not moved. Remove `{ focus: false }` from: `showView("signed-in", { focus: false })` (loginPage), `showView(… "cancelled" : "failed", { focus: false })`, `showView("failed", { focus: false })` (three times, callbackPage), and `showView("failed", { focus: false })` (resetPage). Result: the h1 of the new state gets focus and is read.
- `showSummary(..., { focus: false })` (offline, config failure on load) shows a box that is not announced. In `showSummary`, replace `if (focus) box.focus();` with `if (focus) box.focus(); else setStatus(\`${copy.title}. ${copy.message}\`, root);` and in `watchConnection`'s online branch add `setStatus("", root)` next to `clearSummary(root)`.
- Optional: in `setBusy`, also call `setStatus(busy ? btn.dataset.labelBusy : "")` so the busy state is announced (a changed button label usually is not). Optional: add a **Sign out** button to the enrol view of `mfa.html` (no way out today except the brand link), and hide the "Step 1" section when there is no QR code.

**Dax (`public/js/console/chat.js`, `failSend`)**
- Add before the `SERVER_TEXT_OK` branch: `else if (code === "too_many_jobs") { addError("Two jobs are already running", "Wait for one to finish, then send your request again."); }` (no Try again button). The server string stays as it is.

**Prue**
- Add to the a11y tests: on `/recipe/:id` at 320x568, Tab through every ingredient and assert the focused element's box does not intersect `.recipe-bar` or `.tab-bar` (2.4.11). Add a 320 px and 200% text check that no tab label is clipped (see 14.5). Update any test that asserts changed strings (reasons, "Use my location", resend message, email message).
- Extract the strings in this document into `screen-states.json` and run the copy lint once (it has not been run on any of this copy).

### 14.3 Accessibility review result (WCAG 2.2 AA, by reading code)

| Area | Result |
|---|---|
| Structure | Pass. `lang="en"` everywhere; one h1 per view; header, nav, main, footer; skip link first, target `main#main` has `tabindex="-1"`. Fix: Home hero heading level (item 8). |
| Focus order | Pass with fixes. Recipe order is back, Kitchen mode, h1, chips, ingredients, steps, video, source, allergies, credit, then the bar (matches 5.5). Restaurant back link order: item 1. On every route change `router.js` moves focus to the h1. |
| Focus visible | Pass. `:focus-visible` 3 px ring; whole-card links draw the ring on the card's `::after`, inset so `overflow: hidden` does not clip it. |
| Focus not obscured (2.4.11) | Top bar: pass (`scroll-padding-top` = header + safe area + 16). Tab bar: pass for normal pages (`scroll-padding-bottom` 88 px vs a 65 px bar). **Fail on the recipe page** because of the sticky bar: item 3. Toasts can cover content but are dismissible once item 6 is done. |
| Target size (2.5.8) | Pass. Controls are 44 px (`--tap-min`); see 14.4 for the 36 px exceptions. Ingredient rows are 44 px labels (56 in Kitchen mode). Tab bar items 44 px. |
| Labels and names | Pass. Every input has a visible label; "Cook this" has a hidden suffix with the recipe name; Remove buttons are named "Remove {name}" (visible text is contained in the name, 2.5.3). Save for offline: fix, item 4. |
| Status and live regions | Pass for Home, Restaurants, Search, Saved, Recipe loading (`announce()` into one `role="status"` region; skeletons are `aria-hidden`; counts debounced). Fix: duplicate announcement (item 7), auth terminal states (Mira), Resources offline note (item 13d). |
| Language of parts (3.1.2) | Pass. `nameLang` goes onto the hero h2, day-card h3, dish-card title and link, and the "inspired by" span. Restaurant names are proper names and are not tagged. |
| Images | Pass under the 14.1 e rule. The video iframe has a `title`; no autoplay. |
| Motion | Pass. Smooth scrolling and all animation are off under `prefers-reduced-motion`; skeleton pulse stops. |
| Reflow and zoom | Likely pass (viewport allows zoom, content stacks, the day scroller stacks at 360 px or less). Not measured: 14.5. |
| Auth pages | Pass: visible labels, `autocomplete` values, paste allowed, Show password with fixed label and `aria-pressed`, field errors linked by `aria-describedby` with `aria-invalid`, "Error:" prefix in text, QR image has a text alternative (the key). Fixes under Mira. |
| Honest wording | Pass: no "top rated", "trending", "popular" as a claim. Reasons need the fix in 14.2 (Basil). |

### 14.4 Accepted size exceptions (SC 2.5.8 floor is 24 px; HIG minimum is 28 pt)

At 36 px high, accepted: **Remove** on Saved rows, **Clear search**, **Sort by distance**, **Sort the list** and **Not now**, the header **Search** button, **Install app** and toast buttons (including Dismiss, 44 wide), jump chips. Footer links are 32 px high. All are at or above 24 px, none touch another target, and each has a 44 px alternative or enough spacing. Primary kitchen actions (Save, Kitchen mode, checkboxes) are 44 px or more.

### 14.5 Not verified, and risks

- **Not run:** axe, Playwright, the copy lint, a browser, VoiceOver, TalkBack. Everything above is from reading. Prue's wave C runs and the real-device checklist are still needed.
- **Tab bar at 320 px and at 200% text.** "Restaurants" is the longest label. Grid tracks use `1fr` (min-content), so labels should not clip at 320 px, but at 200% text the five tabs may overflow the pill. Sable and Ines: check it. If it fails, keep all five labels and drop the label font to `--type-caption` at narrow widths before anything else.
- **Header nav versus the 900 px breakpoint.** Nine links need about 930 px; the tab bar disappears at 900 px. Check 900 to 960 px; if the nav overflows, move both breakpoints to 960 px.
- `html:has()` (item 3), `closedby="any"` on the install `<dialog>`, and `role="list"` for Safari are written from memory and **unverified**.
- The knowledge note `knowledge/ux-designer-apple-hig/docs/01` still shows the old map (Recipes, Fridge tabs, password gate). I followed the project docs. Ask Ivo to refresh it.
