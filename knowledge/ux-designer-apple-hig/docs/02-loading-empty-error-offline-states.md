# States: loading, empty, error, offline

Sources (read 2026-12-14):
- Apple HIG, Loading: https://developer.apple.com/design/human-interface-guidelines/loading
- Apple HIG, Alerts: https://developer.apple.com/design/human-interface-guidelines/alerts
- Apple HIG, Tab bars (empty sections): https://developer.apple.com/design/human-interface-guidelines/tab-bars

## Loading (HIG)
- "The best content-loading experience finishes before people become aware of it."
- "Show something as soon as possible ... consider showing placeholder text, graphics, or animations as content loads." Use skeleton cards that are the same size as the real cards, so nothing jumps.
- "Let people do other things in your app ... while they wait." The tab bar stays usable during a load.
- "use a determinate progress indicator when you know how long loading will take, and ... an indeterminate progress indicator when you don't." A streamed console reply is indeterminate; a background agent job shows step N of M from its Blob progress.

## Alerts vs. inline messages (HIG)
- "Use alerts sparingly." "Avoid using an alert merely to provide information."
- "Avoid showing an alert when your app starts ... If your app detects a problem at startup, like no network connection, ... show cached or placeholder data and a nonintrusive label that describes the problem." For offline we use an inline banner, never an alert.
- "Avoid displaying alerts for common, undoable actions." Unsaving a recipe gets an Undo toast, not an alert.
- **Titles:** "Avoid writing a title that doesn't convey useful information — like 'Error'". Describe "what happened, the context ... and why".
- **Buttons:**
  - "Aim for a one- or two-word title that describes the result."
  - "Avoid using OK as the default button title unless the alert is purely informational."
  - "Always use 'Cancel' to title a button that cancels."
- **Tone:** "be direct, and use a neutral, approachable tone ... avoid being oblique or accusatory".

## State table every screen must fill in
| State | Restaurant list | Recipe | Fridge results | Console chat |
|---|---|---|---|---|
| Loading | 4 skeleton cards | photo placeholder + skeleton lines | "Finding recipes with 3 ingredients…" | Typing indicator, announced politely once |
| Empty | n/a (bundled data) | n/a | "No recipe uses all 3. Try removing one." with chips to remove | "Ask the team for a change…" placeholder |
| Error | "Couldn't load restaurants. Pull to retry." + Retry | "TheMealDB isn't responding. Your saved recipes still work." + Retry | same pattern | "The assistant stopped early (time limit). Continue?" |
| Offline | cached list + banner "You're offline. Showing saved data." | saved → full recipe; not saved → "Save recipes to use them offline." | disabled Search with reason shown (not hidden) | Console is unavailable offline: say so plainly |
| Partial | — | recipe with no video → hide the video row, no broken player | fewer matches → show the count honestly | Reply cut off → labelled "partial" |

Error copy never shows status codes, stack traces, URLs or keys. The netlify-engineer's example 1 shows the matching server side.
