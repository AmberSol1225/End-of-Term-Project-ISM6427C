# Visual spec: "Liquid Glass"-style system (Sable)

Files: `public/css/tokens.css` (variables) and `public/css/app.css` (components). Load `tokens.css` first.
Flows, states and copy belong to Wren; HTML belongs to Ines.

## Principles
1. Food photos are the hero. Glass is only for the controls and navigation layer: tab bar, scrolled header, sheets, toasts, the chat composer, small floating buttons over photos.
2. Content (cards, lists, recipe steps, diffs) is opaque. No glass behind reading text.
3. Text on glass is `--text` only (never `--text-secondary`), and every glass has an opaque fallback.
4. Legibility beats effect. If a pair is below AA, raise opacity.
5. No Apple fonts, SF Symbols or Apple artwork. Font stack is `system-ui, "Segoe UI", Roboto, "Noto Sans", sans-serif` (`-apple-system` left out per CLAUDE.md; `system-ui` already resolves to each platform's own font, and we ship no font files). Icons: Lucide (MIT), 24px grid, `currentColor`.

Sources: Apple HIG Materials, Color, Typography, Tab bars (see `knowledge/ui-designer-apple-liquid-glass/docs/01` to `04`, each with its URL); WCAG 2.2 SC 1.4.3, 1.4.11, 2.4.11, 2.5.8.

## Tokens and contrast
Ratios use the WCAG formula, unrounded. "verified" means the same value pair is in the run output of `knowledge/ui-designer-apple-liquid-glass/examples/README.md`. "by hand" means I calculated it without a shell and Prue should re-run the checker (see "Verification gap").

| Token | Light | Dark | Used for |
|---|---|---|---|
| `--bg` | #f6f4ef | #121314 | page |
| `--surface-raised` | #ffffff | #1e2022 | cards, inputs |
| `--surface-sunken` | #ece8df | #2b2e31 | chips, code, skeleton |
| `--text` | #1b1d1f | #f1f1ef | body |
| `--text-secondary` | #4d5257 | #b4b8bc | meta (never on glass or photos) |
| `--accent` | #0b7a75 | #5ad1c8 | primary button, selected pill, user bubble |
| `--on-accent` | #ffffff | #0b1414 | label on accent |
| `--accent-text` | #0a5f5a | #5ad1c8 | links, ghost buttons |
| `--warm` | #b4440f | #ffb68a | paprika text and badges |
| `--success` / `--danger` | #1b6b3a / #b3261e | #7fdc9c / #ffb4ab | status text and borders |
| `--separator` | #767b80 | #8a8f94 | input borders (non-text) |
| `--focus-ring` | #0b57d0 | #a8c7fa | focus outline, 3px, offset 2px |
| `--saffron`, `--mango` | #f2b134, #e07a1f | same | decoration only, never text |

| Pair (use) | Min | Light | Dark | How |
|---|---|---|---|---|
| `--text` on `--bg` (body) | 4.5 | 15.4 | 16.4 | by hand |
| `--text` on `--surface-raised` | 4.5 | 16.9 | 14.5 | by hand |
| `--text-secondary` on `--bg` | 4.5 | 7.2 | 9.3 | by hand |
| `--text-secondary` on `--surface-raised` | 4.5 | 7.9 | 8.2 | by hand |
| `--text-secondary` on `--surface-sunken` (hunk, msg-tool meta) | 4.5 | 6.4 | 6.8 | by hand |
| `--accent-text` on `--bg` (links) | 4.5 | 6.8 | 10.1 | by hand |
| `--accent-text` on `--surface-raised` | 4.5 | 7.5 | 8.9 | by hand |
| `--on-accent` on `--accent` (primary button, user bubble, step numbers) | 4.5 | 5.18 | 10.13 (verified) | by hand / verified |
| `--accent` on `--bg` (non-text) | 3 | 4.7 | 10.1 | by hand |
| `--accent` on glass fallback (selected-tab pill) | 3 | 4.55 | 8.45 (verified) | by hand / verified |
| `--warm` on `--surface-raised` / `--bg` | 4.5 | 5.56 / 5.06 | 9.6 / 10.9 | by hand |
| `--warm` on `--warm-soft` (badge) | 4.5 | 4.71 | 8.0 | by hand |
| `--success` on `--success-soft` (badge) | 4.5 | 5.68 | 8.1 | by hand |
| `--danger` on `--surface-raised` (error text) | 4.5 | 6.5 | 9.6 | by hand (dark verified) |
| `--danger` on `--bg` (field error) | 4.5 | 5.95 | 10+ | by hand |
| `--danger` on `--danger-soft` (badge) | 4.5 | 5.38 | 9.06 | by hand |
| `--text` on `--diff-add-bg` / `--diff-del-bg` | 4.5 | 12+ / 12+ | 12.6 / 12+ | by hand |
| `--separator` on `--bg` (input border) | 3 | 3.89 | 5.7 | verified (light and dark) |
| `--focus-ring` on `--bg` | 3 | 5.8 | 10.8 | verified (light), dark by hand |
| `--text` on glass regular, over white / black / mango photo | 4.5 | pass (verified; same values as the example) | pass (verified; dark over white about 5.5) | verified |
| `--text` on glass thick (sheet, toast), worst case | 4.5 | about 14 | about 12.5 | by hand |
| White hero text on scrim (alpha at least 0.74, over a white photo) | 4.5 | 10.0 | 10.0 | by hand |
| Hero reason chip: white on `rgb(0 0 0 / .5)` over the scrim | 4.5 | above 9 | above 9 | by hand |

Decisions the checker taught us (kept from the example run): the dark accent must be lighter (`#0b6e69` was 2.56:1 on the dark bar). The brief's `#0b7a75` is a little lighter than the example's `#0b6e69`, so links use the darker `--accent-text` (`#0a5f5a`) and `#0b7a75` is only used as a background or a non-text colour.

Colour is never the only signal: tab selection also has `aria-current` and bold text, errors carry a drawn "!" badge (CSS `::before`, empty content); write the message itself, never the word Error, diff lines carry real `+` / `-` characters, scores show a number and a label.

### Verification gap
I have no shell, so I could not run `01-contrast-check.mjs` or `02-glass-fallbacks.mjs`. `tokens.css` keeps the example's token names and colour formats, so Prue can copy the example's `contrast-pairs.json`, add the pairs above, point the checker at `public/css/tokens.css`, and run it. Glass is checked on flat backdrops (white, black, mango); real photos and Safari rendering still need a look on a phone.

## Scale
- Type (rem, px): large title 2.125 (34), title1 1.75 (28), title2 1.375 (22), title3 1.25 (20), body 1.0625 (17), callout 1 (16), subhead 0.9375 (15), footnote 0.8125 (13), caption 0.75 (12, our floor). Inputs are at least 16px so iOS does not zoom. Recipe steps use body at line-height 1.55.
- Spacing: 4, 8, 12, 16, 20, 24, 32, 40, 48 (`--space-1` to `--space-12`).
- Radii: card 22, control 14, sheet 28, pill 999.
- Targets: 44px preferred (`--tap-min`), 24px floor (`--tap-floor`; static chips are 24px tall, interactive chips 36px).
- Elevation: `--shadow-card` (content), `--shadow-float` (glass), `--shadow-sheet`.
- Motion: `--ease` cubic-bezier(.2,.8,.2,1), 160 / 240 / 300 ms, transform and opacity only. All non-essential animation sits inside `prefers-reduced-motion: no-preference`, plus a reduce override.

## Fallbacks (all in `.glass`, the scrolled `.site-header`, and so the tab bar, sheet, toast, composer)
| Condition | Result |
|---|---|
| default | translucent bg, `blur(20px) saturate(160%)`, hairline border, 1px highlight |
| no `backdrop-filter` support | opaque `--glass-regular-fallback` |
| `prefers-reduced-transparency: reduce` | opaque, no blur |
| `prefers-contrast: more` | opaque, no blur, 2px border; hairlines become `--separator` |
| `forced-colors: active` | `Canvas` / `CanvasText` |
| `prefers-color-scheme: dark` | dark tokens (system only, no manual toggle) |
| `prefers-reduced-motion: reduce` | no animation or transitions |

## Components (class names are a contract; extra names are additions)
Layout: `.page` (shell; `.page--bare` has no tab bar), `.container` (`.container--reading`), `.stack` (`-sm`, `-lg`, `-xl`), `.cluster`, `.grid` (1 col, 2 from 600px, 3 from 960px; `.grid--2`), `.section`, `.section-head`, `.scroller` (horizontal snap row), `.skip-link`, `.visually-hidden`.
Chrome: `.site-header` (+ `.site-header-inner`, `.site-brand`, `.site-brand-mark`; add `.is-scrolled` from JS to turn on glass), `.site-nav` (from 900px), `.tab-bar` (+ `.tab-bar-item`, `.tab-bar-icon`, `.tab-bar-badge`; hidden from 900px), `.site-footer`.
Content: `.card` (+ `.card-media`, `.card-body`, `.card-title`, `.card-meta`, `.card-footer`, `.card-link`, `.card--compact`), `.hero` (+ `.hero-media`, `.hero-body`, `.hero-eyebrow`, `.hero-title`, `.hero-sub`), `.list` (+ `.list-item`, `.list-item-body`, `.list-item-title`, `.list-item-meta`, `.list-item-chevron`, `.list-heading`), `.ingredients` (+ `.ingredient-measure`, `.ingredient-name`), `.recipe-steps`, `.attribution`, `.empty-state` (+ `.empty-state-title`), `.skeleton` (+ `.skeleton-line`, `.skeleton-media`).
Controls: `.btn` with `.btn-primary`, `.btn-secondary`, `.btn-ghost`, `.btn-danger`, `.btn-block`, `.btn-sm`, `.btn-icon`; `.chip` (static, or `button`/`a` with `aria-pressed`), `.badge` (`-warm`, `-success`, `-accent`, `-danger`), `.score` (+ `.score-value`, `.score-label`), `.link`, `.field` (+ `.field-label`, `.field-hint`, `.field-error`, `.field-check`, `.input`), `.divider`, `.glass-fab`.
Feedback: `.alert` with `.alert-info`, `.alert-success`, `.alert-error`, `.alert-warning`; `.toast`; `.sheet` (+ `.sheet-backdrop`, `.sheet-grabber`, `.sheet-head`, `.sheet-actions`); both `<dialog class="sheet glass glass--thick">` and a div with `.sheet-backdrop` work.
Console: `.diff` (+ `.diff-add`, `.diff-del`, `.diff-hunk`), `.chat` (+ `.chat-log`, `.msg-user`, `.msg-agent`, `.msg-tool`, `.msg-author`, `.composer`), `.agent-card` (+ `.agent-avatar`).
Type helpers: `.page-title`, `.title-1`, `.section-title`, `.title-3`, `.eyebrow`, `.meta`, `.caption`.

## Screen sketches (text)
**Home (phone, 390 wide)**
```
[ safe-area top ]
Large title "South Florida Eats"          (.page-title, header turns glass on scroll)
Search field                              (.field .input type=search)
EYEBROW  Today's pick
+----------------------------------+      .hero  (4:5 photo, scrim at bottom)
|            (dish photo)          |
|  ........ scrim >= .72 .........  |
|  Ropa vieja                       |      .hero-title
|  at Versailles - Little Havana    |
|  (Cuban) (Slow-cooked) (Match 82%)|      .chip x3 reasons, dark fill
+----------------------------------+
Coming up                       See all  .section-head
[Tue card][Wed card][Thu card] ->        .scroller > .card.card--compact
Restaurants                              .section-title
+-----------+ +-----------+              .grid > .card (card-media 4:3 + body)
| photo     | | photo     |
| Name      | | Name      |
| Cuisine   | | Cuisine   |
+-----------+ +-----------+
(  Restaurants  Recipes  Saved  Fridge  )   .tab-bar, floating glass pill
```
**Restaurant**: back button (`.btn-ghost`, "< Restaurants"), title, cuisine meta, grid of dish cards (photo, name, `.badge` "Signature dish #n", `.score` with label).
**Recipe (kitchen mode)**: hero image (no text on photo besides the title on scrim), `.score` + completeness badge, `.ingredients` checklist (44px rows, measure first), `.recipe-steps` (17px, 1.55), video link, `.attribution`, sticky primary `.btn` "Save for offline".
**Saved / empty**: `.empty-state` with icon, title, one sentence, a primary button.
**Loading**: `.skeleton-media` and `.skeleton-line` inside `.card`, `aria-hidden="true"`, with one `role="status"` "Loading" line.
**Console**: `.agent-card` list, then `.chat` with `.chat-log` (`role="log"`), `.composer` glass, proposal as `.card` with file `.list` and `.diff` (`tabindex="0"`, `aria-label`), and a confirm `.sheet` for Approve.
**Sign-in** (`.page--bare`): centred `.card`, `.field` x2, `.btn-primary btn-block`, `.divider` "or", `.btn-secondary` "Continue with Google", `.link` "Forgot password".

## Notes for Ines
- Link both sheets in this order in every page head: `tokens.css`, `app.css`. Add `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">` (needed for `env(safe-area-inset-*)`).
- Glass is a class you add: tab bar `class="tab-bar glass"`, sheet `class="sheet glass glass--thick"`, toast `class="toast glass glass--thick"`, composer `class="composer glass"`, floating photo buttons `class="glass-fab glass"`.
- Header: toggle `.is-scrolled` on `.site-header` when `scrollY > 8` (use an IntersectionObserver or a passive scroll listener).
- Tab bar: `<nav class="tab-bar glass" aria-label="Main">` with `a.tab-bar-item`, each holding `span.tab-bar-icon` (aria-hidden, a Lucide SVG) and a text label. Set `aria-current="page"` on the active item. Put the same links in `.site-nav`; from 900px CSS hides the tab bar and shows `.site-nav`.
- Console tab appears only for `super_admin` (CLAUDE.md D5, as re-read this session). Do not render it for other roles.
- Hero: `<article class="hero">` with `.hero-media > img` (use `/large`, set `alt` to the meal name, give `width`/`height`) and `.hero-body` last. One `a.card-link` on the title makes the whole hero clickable.
- Cards: images need `width`/`height` or the `.card-media` ratio, `loading="lazy"`, `decoding="async"`, `/medium` in lists. Whole-card links use `a.card-link` on the title.
- Scrollers and diffs scroll horizontally, so give them `tabindex="0"` and an `aria-label` unless they contain focusable children.
- Fields: wire `aria-describedby` to the hint and error ids, set `aria-invalid="true"` on error; a drawn "!" badge marks the error; write the message itself, never the word Error.
- Ingredients: `li > label > input[type=checkbox] + span.ingredient-measure + span.ingredient-name`.
- Diff lines: one element per line (`span` or `div`, `.diff-add` / `.diff-del` / `.diff-hunk`), and keep the leading `+` / `-` characters in the text. Build with `textContent`, never `innerHTML`.
- Use `[hidden]` to hide things; it is forced to `display: none`.
- Move focus to the new view's `<h1 tabindex="-1">`; the CSS removes its outline because it is not a control.
- Add `.is-offline` banners with `.alert .alert-info`; status messages go in `role="status"`.
- Credit TheMealDB in `.attribution` on every recipe; keep the footer line "Not affiliated with the restaurants listed."
- Mobile-only layout is the default. There are no JS-dependent styles except `.is-scrolled`.

## Open for Wren
- Whether the Today's-pick hero reasons are 2 or 3 chips (CSS wraps either).
- Tab labels: knowledge doc 04 says Restaurants, Recipes, Saved, Fridge; the apple-hig-ux skill says Restaurants, Search, Saved, Console. Wren decides; the CSS supports 3 to 5 items without change.
