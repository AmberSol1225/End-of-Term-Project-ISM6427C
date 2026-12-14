# Accessible interaction: sizes, spacing, motion, time, cognition

Sources (read 2026-12-14):
- Apple HIG, Accessibility: https://developer.apple.com/design/human-interface-guidelines/accessibility
- W3C, Understanding WCAG 2.2 SC 2.5.8 Target Size (Minimum): https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html

## Apple HIG, Accessibility
- **Control size:** on iOS/iPadOS the "default control size" is **44x44 pt** and the minimum is **28x28 pt**.
- **Spacing:** "add about 12 points of padding around elements that include a bezel. For elements without a bezel, about 24 points of padding."
- **Text size:** "give people the option to enlarge text by at least 200 percent".
- **Colour:** "Convey information with more than color alone."
- **Gestures:**
  - "Support simple gestures for common interactions."
  - "Offer alternatives to gestures ... if you use a swipe gesture to dismiss a view, also make a button available."
- **Keyboard:** "Let people use the keyboard alone to navigate and interact with your app."
- **Time limits:** "Minimize use of time-boxed interface elements ... Prefer dismissing views with an explicit action." Toasts with Undo stay until dismissed, or at least 10 s, and pause while focused or hovered.
- **Motion:** "Be cautious with fast-moving and blinking animations." When Reduce Motion is on, reduce "zooming, scaling, and peripheral motion"; prefer "Replacing transitions in x-, y-, and z-axes with fades" and "Avoiding animating into and out of blurs". On the web this is `prefers-reduced-motion: reduce`.
- **Media:** "Avoid autoplaying audio and video content without also providing controls." Recipe YouTube links open on tap; they never autoplay.
- **Cognitive:** "Keep actions simple and intuitive."

## WCAG 2.5.8 Target Size (Minimum), AA
- "The size of the target for pointer inputs is at least 24 by 24 CSS pixels", unless one of five exceptions applies:
  - **Spacing:** a 24 px circle centred on each undersized target does not intersect another target or circle.
  - **Equivalent:** another control that meets the size does the same thing.
  - **Inline:** links in a sentence.
  - **User agent control:** the browser's default rendering, unmodified.
  - **Essential.**
- "it must be conceptually possible to draw a solid 24 by 24 CSS pixel square ... completely within the target." Rounded corners can shrink the usable area.
- "The requirement is independent of the zoom factor." Zooming in does not make a too-small target pass.

## Our rule
- **Aim:** 44×44 CSS px for every control in the app (Apple's default).
- **Floor:** 24×24 CSS px, enforced by tests (WCAG AA). Anything between 24 and 44 needs a written reason in the design review.
- `examples/02-approve-dialog-check.mjs` measures this in a browser.
