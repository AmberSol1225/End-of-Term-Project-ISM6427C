# Materials and Liquid Glass (Apple HIG), translated to the web

Source (read 2026-12-14): Apple Human Interface Guidelines, Materials, https://developer.apple.com/design/human-interface-guidelines/materials

## What Apple says
- **Two kinds of material.** "Apple platforms feature two types of materials: Liquid Glass, and standard materials." Liquid Glass "forms a distinct functional layer for controls and navigation elements — like tab bars and sidebars — that floats above the content layer".
- **"Don't use Liquid Glass in the content layer."** Use standard materials for content such as app backgrounds. The exception is transient controls like sliders.
- **"Use Liquid Glass effects sparingly."** "Limit these effects to the most important functional elements in your app."
- **Two variants:**
  - *regular* "blurs and adjusts the luminosity of background content to maintain legibility". Use it when there is a lot of text: alerts, sidebars, popovers.
  - *clear* "is highly translucent". Use it only "for components that appear over visually rich backgrounds", such as photos and video.
- **Dimming under clear glass:** "If the underlying content is bright, consider adding a dark dimming layer of 35% opacity."
- **System settings change the look.** The variants "can differ in response to certain system settings, like ... accessibility settings that reduce transparency".
- **Standard materials:**
  - iOS has four: ultraThin, thin, regular (the default) and thick.
  - "Thicker materials, which are more opaque, can provide better contrast for text"; thinner ones help people "retain their context".
  - Avoid the quaternary label level on thin and ultraThin, "because the contrast is too low".
- **Choose by meaning, not by look:** "Avoid selecting a material or effect based on the apparent color it imparts to your interface."

## Our web translation (Sable's rules)
| Apple concept | CSS in this project |
|---|---|
| Liquid Glass, regular (tab bar, sheets, console composer) | `background: var(--glass-regular-bg); backdrop-filter: blur(20px) saturate(160%);` plus a 1px hairline border |
| Liquid Glass, clear (only over the dish photo header) | `--glass-clear-bg` plus a `rgb(0 0 0 / .35)` dimming layer whenever the photo is bright |
| Standard material, thick (cards in the content layer) | An opaque `--surface-raised`, with no blur, because glass is not allowed in the content layer |
| Reduce Transparency | `@media (prefers-reduced-transparency: reduce)` switches glass to an opaque surface |
| Increase Contrast | `@media (prefers-contrast: more)` switches glass to opaque with a 2px border |
| No `backdrop-filter` support | `@supports not (backdrop-filter: blur(1px))` makes glass opaque |

- Never put glass behind long reading text, such as recipe steps.
- Apple's guidance is written for native apps. Doing this in CSS is our adaptation, not an Apple API. We ship **no Apple fonts, SF Symbols or Apple artwork** (`CLAUDE.md`).
