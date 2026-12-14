---
name: apple-hig-ux
description: "Wren's UX rules: Apple Human Interface Guidelines patterns adapted to this web app (tab bar, navigation stack, sheets, lists, empty/error/offline states, kitchen-friendly recipe view, install help, the console approve flow). Use when designing or reviewing any screen, flow, navigation or interaction."
---

# Apple HIG-style UX (owner: Wren)

Principle: feel at home on an iPhone (clarity, deference to content, depth) while staying a standards-based web app that also feels right on Android. Follow Apple's published guidance at https://developer.apple.com/design/human-interface-guidelines/ ; do not copy Apple assets (see `attribution-and-licensing`).

## Information architecture
- **Tab bar** (bottom, 3–4 items): Restaurants · Search · Saved · (Console, shown only after console login).
- **Navigation stack** within a tab: Restaurant list → Restaurant → Dish/Recipe. Large title on top-level screens, an inline title when scrolled, an in-app back button ("‹ Restaurants").
- **Sheets** for secondary tasks: install help, filters, the proposal diff. Swipe-down or a Close button to dismiss; focus returns to the trigger.

## Key screens
1. **Restaurants:** searchable list grouped by county ("Near you" first when `context.geo` says Florida). Rows: name, cuisine, city, chevron.
2. **Restaurant:** signature dishes as cards (photo, name, "Signature dish #n", match label).
3. **Recipe (kitchen mode):** hero photo; ingredient checklist (big tap targets, measures first); numbered steps; "Keep screen awake" toggle where supported (Screen Wake Lock API); video link; completeness and match labels with a short "What's this?"; attribution line; "Save for offline".
4. **Saved:** works offline; swipe or a button to remove.
5. **Console (team only):** agent list (name, model, personality) → chat; job progress list; proposal card with diff, file list and a two-step Approve ("Approve and publish to the live site?" confirmation).

## States (design every one)
Loading (skeletons, not spinners, for lists) · Empty ("No home recipe yet" with an explanation) · Offline (banner + saved recipes) · Error (plain words + Retry) · Install help (iOS sheet) · Update available (toast) · Console: 401 → login; job paused → Continue; proposal stale/rejected → why.

## Interaction rules
- Primary actions in thumb reach (bottom). Destructive or publishing actions need confirmation.
- Respect reduced motion; transitions ≤ 300 ms.
- Copy: short, friendly, honest. Never "top rated" (see `recipe-scoring`).
- Accessibility is part of every design (see `accessibility-wcag22`).

## Hand-off to Sable and frontend-engineer
For each screen: a wireframe (ASCII or HTML), states, copy, focus order and the accessibility notes.
