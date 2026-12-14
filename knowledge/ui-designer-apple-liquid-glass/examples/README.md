# Sable (UI designer): worked examples

| # | Files | What good looks like | Source |
|---|---|---|---|
| tokens | `tokens.css`, `glass.css`, `demo.html` | Colour, type and size tokens for light and dark mode. One glass material, used only on the tab bar (the functional layer), with fallbacks for no `backdrop-filter`, Reduce Transparency, Increase Contrast and forced colours. The page is phone-first and respects the safe area. | [HIG Materials](https://developer.apple.com/design/human-interface-guidelines/materials), [HIG Color](https://developer.apple.com/design/human-interface-guidelines/color), [HIG Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars) |
| 1 | `01-contrast-check.mjs`, `contrast-pairs.json` | Every pair of colours we use is listed with how it is used. The check computes WCAG 2.2 contrast, without rounding, in light and dark mode, including text on glass over white, black and a bright food-orange backdrop. | [WCAG 1.4.3 Understanding](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html), [HIG Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility) |
| 2 | `02-glass-fallbacks.mjs` | Renders `demo.html` in Chromium on an iPhone 13 profile. It proves the blur is on by default; the bar turns opaque when transparency is reduced, when more contrast is requested, and in forced colours; each tab is at least 44×44 px; and the last card is not hidden under the bar. | [HIG Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility), [WCAG 2.5.8](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) |

## Commands and verified output (2026-12-14)
```
node 01-contrast-check.mjs      # 26 lines of "pass ..." then:
pass dark  10.13:1 (min 4.5) primary button label
pass dark   8.45:1 (min 3) selected-tab pill (non-text)
OK 01-contrast-check

node 02-glass-fallbacks.mjs
default:                 backdrop-filter=blur(20px) saturate(1.6), background=rgba(250, 249, 246, 0.72)
reduced transparency:    backdrop-filter=none, background=rgb(242, 240, 234)
more contrast:           backdrop-filter=none, border=2px
forced colors:           backdrop-filter=none
dark:                    background=rgba(30, 32, 34, 0.7)
tab sizes (CSS px):      [[93,47],[93,47],[93,47],[93,47]]
scrolled to end:         last card bottom 592 <= bar top 603
OK 02-glass-fallbacks
```

**What the check caught.** The first version used the light-mode teal `#0b6e69` as the dark-mode accent. The checker failed it at **2.56:1** for the selected-tab pill against the dark bar, below the 3:1 minimum for non-text elements. Dark mode now uses `#5ad1c8` with dark text on it (10.13:1). This is why the check runs on every change to the tokens.

## Not verified here
- The glass contrast composites flat backdrops and ignores `saturate()`. Real photos vary, so also look at it on a real phone.
- Chromium renders `backdrop-filter` in this test. Safari on iOS also needs the `-webkit-` prefix, which `glass.css` includes. Rendering on a real iPhone is still a manual check.
