---
name: accessibility-wcag22
description: WCAG 2.2 AA requirements for this app (semantics, alt text, 24px targets, contrast, focus not obscured, reflow and zoom, live regions for streamed chat, accessible login, lang for Spanish dish names) and how to check them. Use when designing, building, reviewing or testing any UI.
---

# Accessibility: WCAG 2.2 AA (owner: Wren; tested by qa-engineer)

Background: `docs/05-testing-and-accessibility.md` §5.3. Standard: https://www.w3.org/TR/WCAG22/

## Must-dos
- **Structure:** `<html lang="en">`; one `<h1>` per view; landmarks (`header`, `nav`, `main`); "Skip to content" link. Ingredients `<ul>` with real checkboxes and labels; steps `<ol>`.
- **Language of parts:** dish names in Spanish or Haitian Creole get `lang="es"` / `lang="ht"` (from `nameLang` in `restaurants.json`).
- **Images:** meal photo `alt` = the meal name; decorative ingredient icons `alt=""`. Video iframe has a `title`; no autoplay.
- **Targets:** ≥ 24×24 CSS px (SC 2.5.8); primary kitchen actions ≥ 44×44.
- **Contrast:** text 4.5:1 (large 3:1); UI and focus indicators 3:1, including text on glass (see `liquid-glass-visual-design`).
- **Focus:** always visible (2.4.7); not hidden behind sticky bars (2.4.11). Use `scroll-padding` equal to the bar heights. On view change, move focus to the new `<h1>` (`tabindex="-1"`).
- **Reflow/zoom:** works at 320 px width and 200% text; never disable zoom.
- **Motion:** honour `prefers-reduced-motion`; nothing flashes.
- **Status messages** (saved, offline, deploying, errors) in `role="status"` / `aria-live="polite"` (4.1.3).
- **Chat:** the message list is `role="log"`. Do **not** announce every streamed token; update a visually hidden live region once the reply is done. Label the input and Send button.
- **Login:** a visible label; paste and password managers allowed; no cognitive test (3.3.8); errors linked with `aria-describedby`.
- **Dialogs/sheets:** `<dialog>` or `role="dialog"` with `aria-modal`, focus trapped and returned on close, Escape closes.
- **Approve flow:** the diff is readable as text (not colour-only); added/removed lines also get +/− markers.

## How to check
1. Automated: `@axe-core/playwright` with tags `wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa` on every main view (see `testing-automation`).
2. Keyboard-only pass through every flow.
3. VoiceOver (iPhone) and TalkBack (Android) pass on the main journey and the console before each demo.
Automated tools catch only part of WCAG; the manual passes are required.
