---
name: liquid-glass-visual-design
description: "Sable's visual system: an Apple-style \"Liquid Glass\" look for the web (translucent layered materials with legible fallbacks, depth, system-font type scale, colour tokens with contrast checks, motion, icons) delivered as CSS custom properties. Use when choosing colours, type, materials, icons or motion, or when writing or reviewing CSS for look and feel."
---

# Liquid Glass visual design (owner: Sable)

Goal: Apple's Liquid Glass idea (translucent, light-refracting layers that float above content), built with web standards and our own assets. Content (food photos) is the hero; glass is for **controls and navigation layers only**, never for body text blocks.

## Tokens (`public/css/tokens.css`)
```css
:root {
  --font: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", sans-serif;
  --text-largetitle: 2.125rem; --text-title: 1.375rem; --text-body: 1.0625rem; --text-caption: 0.8125rem;
  --radius-card: 22px; --radius-control: 14px; --radius-pill: 999px;
  --space-1: 4px; --space-2: 8px; --space-3: 12px; --space-4: 16px; --space-6: 24px;
  --accent: #0b7a75;              /* SoFlo teal; check contrast */
  --bg: #f5f5f7; --label: #1d1d1f; --label-2: #4a4a4f;
  --glass-bg: rgb(255 255 255 / 0.55);
  --glass-border: rgb(255 255 255 / 0.6);
  --glass-blur: saturate(180%) blur(20px);
  --shadow-float: 0 8px 32px rgb(0 0 0 / 0.12);
  --ease: cubic-bezier(.2,.8,.2,1);
}
@media (prefers-color-scheme: dark) {
  :root { --bg: #000; --label: #f5f5f7; --label-2: #c7c7cc; --glass-bg: rgb(30 30 32 / 0.55); --glass-border: rgb(255 255 255 / 0.12); }
}
```

## Glass material
```css
.glass {
  background: var(--glass-bg);
  -webkit-backdrop-filter: var(--glass-blur); backdrop-filter: var(--glass-blur);
  border: 1px solid var(--glass-border); box-shadow: var(--shadow-float);
}
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .glass { background: color-mix(in srgb, var(--bg) 94%, transparent); }
}
@media (prefers-reduced-transparency: reduce), (prefers-contrast: more) {
  .glass { background: var(--bg); -webkit-backdrop-filter: none; backdrop-filter: none; }
}
```
Use it for: the tab bar, the navigation bar when scrolled, sheets, floating buttons and the install/update toasts.

## Legibility rules (non-negotiable)
- Text on glass must meet **4.5:1** contrast against the worst-case background behind it. Test over a dark and a bright food photo. If it fails, raise opacity; legibility beats effect.
- UI components and focus rings ≥ 3:1. Focus ring: `outline: 3px solid var(--accent); outline-offset: 2px`.
- Never put long text over photos. Use a scrim gradient for hero titles.

## Motion
Spring-like `--ease`, 200–300 ms, transform/opacity only. Disable non-essential motion under `prefers-reduced-motion: reduce`.

## Icons and imagery
Open-licence SVG icons (e.g. Lucide) or our own, 24 px grid, `currentColor`. **No SF Symbols, SF Pro files or Apple logos.** Food photos: `/medium` in lists, `/large` on detail, `aspect-ratio` set to avoid layout shift. App icon: our own mark on a teal background, plus a maskable variant.

## Hand-off
Tokens file, a component sheet (button, card, list row, tab bar, sheet, toast, chat bubble, diff block) as HTML/CSS, light and dark, plus contrast measurements.
