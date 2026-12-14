# Tab bars (the glass element we actually ship)

Source (read 2026-12-14): Apple HIG, Tab bars, https://developer.apple.com/design/human-interface-guidelines/tab-bars

- "Use a tab bar to support navigation, not to provide actions." Actions belong in a toolbar.
- "Make sure the tab bar is visible when people navigate to different sections." Hiding it is acceptable only under a modal.
- "Avoid overflow tabs." "Don't disable or hide tab bar buttons, even when their content is unavailable ... If a section is empty, explain why."
- "Include tab labels ... Use single words whenever possible."
- "Use a badge to indicate that critical information is available." Reserve badges for critical information. Our one badge is pending proposals in the console.
- "Avoid applying a similar color to tab labels and content layer backgrounds." "prefer a monochromatic appearance."
- On iOS: "A tab bar floats above content at the bottom of the screen. Its items rest on a Liquid Glass background that allows content beneath to peek through."
- The page recommends SF Symbols. **We cannot use SF Symbols** (Apple's licence; `CLAUDE.md` forbids Apple symbols). We draw our own simple SVG icons, filled style as the HIG suggests, each with a text label.

## Our tab bar spec (Sable → frontend-engineer)
- **Tabs:** Restaurants · Recipes · Saved · Fridge. That is 4 tabs, so nothing overflows on a 320 px-wide screen.
- **Position:** `position: fixed; bottom: 0`, with `padding-bottom: env(safe-area-inset-bottom)`. This needs `viewport-fit=cover` in the viewport meta tag.
- **Material:** glass regular, monochrome labels. The selected tab gets an accent pill *behind* its icon (colour on the background, not on the text) plus `aria-current="page"`, so the state does not rely on colour alone.
- **Size:** each tab is at least 44×44 px (Apple's default control size; WCAG's floor is 24×24).
- **Content:** the page gets `padding-bottom` equal to the bar's height, so the last item is never hidden behind it (WCAG 2.4.11, Focus Not Obscured).
