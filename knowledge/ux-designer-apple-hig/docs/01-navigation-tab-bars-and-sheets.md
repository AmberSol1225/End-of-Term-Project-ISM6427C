# Navigation: tab bars and sheets

Sources (read 2026-12-14):
- Apple HIG, Tab bars: https://developer.apple.com/design/human-interface-guidelines/tab-bars
- Apple HIG, Sheets: https://developer.apple.com/design/human-interface-guidelines/sheets

## Tab bars
- "A tab bar lets people navigate between top-level sections of your app." Tab bars also "let people quickly switch between sections ... while preserving the current navigation state within each section". Each tab keeps its own scroll position and back stack.
- "Use a tab bar to support navigation, not to provide actions."
- "Make sure the tab bar is visible when people navigate to different sections." The exception is "when a modal view covers the tab bar".
- "Avoid overflow tabs." Keep the number of tabs that fits on the narrowest phone.
- "Don't disable or hide tab bar buttons, even when their content is unavailable ... If a section is empty, explain why its content is unavailable." Saved is empty until you save something, so it shows an empty state that explains how; the tab never disappears.
- "Include tab labels ... Use single words whenever possible."
- "Reserve badges for critical information."

## Sheets
- "A sheet helps people perform a scoped task that's closely related to their current context." Examples here: install help, the ingredient-substitution note, the console's diff review.
- "Display only one sheet at a time from the main interface." Close the first sheet before opening another.
- "Provide an alternative to the Done button." Pair Done with Cancel, or with Back in a multi-step flow. "Avoid showing all three buttons — Cancel, Done, and Back — together."
- **Button placement on iOS:** "the Cancel button belongs on the leading edge of the top toolbar ... the Done button belongs on the trailing edge."
- **Resizing:**
  - "Sheets resize according to their detents". *medium* is about half height; *large* is full height.
  - "consider supporting the medium detent to allow progressive disclosure".
  - "Include a grabber in a resizable sheet." A grabber "works with VoiceOver".
- **Dismissing:** "Support swiping to dismiss a sheet. ... If people have unsaved changes ..., use an action sheet to let them confirm." On the web, swipe is an extra: Esc and a visible Cancel button are required.
- "For complex or prolonged user flows, consider alternatives to sheets", such as a full-screen view. The console's multi-file diff is a full page, not a sheet.

## Our navigation map
```
Tab: Restaurants ─ list ─▶ restaurant ─▶ dish ─▶ recipe (TheMealDB)
Tab: Recipes     ─ search ─▶ recipe
Tab: Saved       ─ saved recipes (works offline) ─▶ recipe
Tab: Fridge      ─ pick ingredients ─▶ matches ─▶ recipe
Sheets: Install help (iOS) · Share · Unit converter
Console (separate, password-gated, no tab bar): Chat ─▶ Proposal ─▶ full-page diff ─▶ Approve alert
```
