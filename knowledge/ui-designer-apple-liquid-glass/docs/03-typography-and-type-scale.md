# Typography

Source (read 2026-12-14): Apple HIG, Typography, https://developer.apple.com/design/human-interface-guidelines/typography

## Apple HIG facts
- **Default and minimum text size on iOS/iPadOS:** 17 pt default, 11 pt minimum.
- "In general, avoid light font weights." Prefer Regular, Medium, Semibold or Bold.
- "Minimize the number of typefaces you use."
- "Make sure your app's layout adapts to all font sizes." "Keep text truncation to a minimum as font size increases." "Consider adjusting your layout at large font sizes" (stacked layouts).
- **iOS Dynamic Type at the default "Large" setting (size/leading in points):**

  | Style | Weight | Size | Leading |
  |---|---|---|---|
  | Large Title | Regular | 34 | 41 |
  | Title 1 | Regular | 28 | 34 |
  | Title 2 | Regular | 22 | 28 |
  | Title 3 | Regular | 20 | 25 |
  | Headline | Semibold | 17 | 22 |
  | Body | Regular | 17 | 22 |
  | Callout | Regular | 16 | 21 |
  | Subhead | Regular | 15 | 20 |
  | Footnote | Regular | 13 | 18 |
  | Caption 1 | Regular | 12 | 16 |
  | Caption 2 | Regular | 11 | 13 |

- Apple's accessibility page: "give people the option to enlarge text by at least 200 percent".

## Our web scale
- iOS points map 1:1 to CSS px at the default zoom, which is a reasonable approximation for layout.
- Every size is in `rem`, so browser text-size settings and zoom work. 200% zoom must not lose content (WCAG 1.4.4 / 1.4.10).
- Font stack: `system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif`. This asks for the visitor's own system font, so we bundle and name no Apple font files. Whether naming `-apple-system` in a stack counts as using an Apple font is a judgment call; we treat it as acceptable because nothing is shipped. Flag it to the project lead if in doubt.

| Token | rem | px | From |
|---|---|---|---|
| `--type-large-title` | 2.125 | 34 | Large Title |
| `--type-title1` | 1.75 | 28 | Title 1 |
| `--type-title2` | 1.375 | 22 | Title 2 |
| `--type-title3` | 1.25 | 20 | Title 3 |
| `--type-body` / `--type-headline` | 1.0625 | 17 | Body / Headline |
| `--type-callout` | 1 | 16 | Callout |
| `--type-subhead` | 0.9375 | 15 | Subhead |
| `--type-footnote` | 0.8125 | 13 | Footnote |
| `--type-caption` | 0.75 | 12 | Caption 1 (our floor; Apple's minimum is 11) |

- Recipe steps use Body at a line-height of about 1.45, for reading at arm's length in the kitchen.
