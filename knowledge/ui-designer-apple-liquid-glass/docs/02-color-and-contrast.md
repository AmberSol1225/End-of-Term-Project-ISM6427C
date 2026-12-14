# Color and contrast

Sources (read 2026-12-14):
- Apple HIG, Color: https://developer.apple.com/design/human-interface-guidelines/color
- Apple HIG, Accessibility (Vision): https://developer.apple.com/design/human-interface-guidelines/accessibility
- W3C, Understanding WCAG 2.2 SC 1.4.3 Contrast (Minimum): https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html

## Apple HIG, Color
- "Avoid using the same color to mean different things."
- "Make sure all your app's colors work well in light, dark, and increased contrast contexts."
- "Avoid relying solely on color to differentiate between objects, indicate interactivity, or communicate essential information." Our match score shows a number and a label, not only a coloured dot.
- **Liquid Glass color:**
  - "By default, Liquid Glass has no inherent color, and instead takes on colors from the content directly behind it."
  - "Apply color sparingly to the Liquid Glass material ... To emphasize primary actions, apply color to the background rather than to symbols or text."
  - "Refrain from adding color to the background of multiple controls."
  - "If your app features colorful backgrounds or visually rich content, prefer a monochromatic appearance for toolbars and tab bars." Food photos are visually rich, so our tab bar is monochrome, and the accent colour is used only for the selected tab's indicator and the primary button.
- "Avoid hard-coding system color values." Apple's published values "may fluctuate". We define our own palette and do not copy Apple's system colours.

## Contrast thresholds
- Apple's Accessibility page says its Accessibility Inspector uses WCAG AA as guidance:

  | Text size | Weight | Minimum |
  |---|---|---|
  | up to 17 pt | all | 4.5:1 |
  | 18 pt | all | 3:1 |
  | all | bold | 3:1 |

- WCAG 1.4.3, which is what we must meet on the web:
  - Text needs "at least 4.5:1".
  - Large-scale text needs "at least 3:1". Large means "18 point text or 14 point bold". With "`1pt = 1.333px`", that is "approximately `18.5px` and `24px`".
  - "the computed values should not be rounded (e.g., 4.499:1 would not meet the 4.5:1 threshold)."
  - Logotypes and incidental text are exempt.
- The formula, from WCAG's definitions:
  - Contrast ratio `(L1 + 0.05) / (L2 + 0.05)`, where L1 is the lighter colour.
  - Relative luminance `L = 0.2126 R + 0.7152 G + 0.0722 B`.
  - Each channel is `c/12.92` if `c <= 0.04045`, else `((c+0.055)/1.055)^2.4`.
- Non-text UI parts, such as borders and focus rings, need 3:1 (SC 1.4.11, named on the same page).

## How we check it
`examples/01-contrast-check.mjs` reads `examples/tokens.css`, computes every text/background pair in light and dark mode, and fails when any pair is below its threshold. For glass, it checks text against the **opaque fallback**. It also checks against the worst case: glass over a pure-white photo and over a pure-black one.
