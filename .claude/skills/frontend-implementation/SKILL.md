---
name: frontend-implementation
description: How screens are built in this project (semantic HTML, CSS custom properties from Sable's tokens, plain ES modules, phone-first responsive layout, small client router, SSE chat client, diff view, no third-party scripts). Use when writing or reviewing anything in public/ other than the manifest and service worker.
---

# Front-end implementation (owner: frontend-engineer)

## Stack
- **No framework, no bundler** for now: `public/index.html`, `public/css/*.css`, `public/js/*.js` as ES modules (`<script type="module">`). If a build step becomes necessary, the architect decides (ADR).
- No third-party scripts, fonts or analytics; CSP is `connect-src 'self'`, with images allowed only from `self` and `themealdb.com`.

## Structure
```
public/
  index.html            app shell, tab bar, <main id="view">
  css/tokens.css        from Sable
  css/app.css           components, built on the tokens only
  js/app.js             boot, router, SW registration, install UI
  js/router.js          hash or History API routes → view functions
  js/api.js             fetch wrappers for /api/* (JSON, errors, timeouts)
  js/views/*.js         restaurants, restaurant, recipe, saved, console/*
  js/console/chat.js    SSE client
```

## Rules
- Render with DOM APIs or `<template>` cloning. **Never** inject API or model text with `innerHTML`; use `textContent`. Escape everything; recipe and chat text are untrusted.
- Every view: sets `document.title`, moves focus to its `<h1>`, and handles loading/empty/error/offline states (from Wren's specs).
- Phone-first CSS: one column to 600 px, two columns above; `env(safe-area-inset-*)` on fixed bars.
- Images: `width`/`height` or `aspect-ratio`, `loading="lazy"`, `decoding="async"`, `/medium` in lists.

## Agent Console client
- Sign-in is Supabase Auth in the browser (`supabase-auth` skill): load `/vendor/supabase.js`, read `GET /api/config`, create the client with `flowType: "pkce"`. There is no `/api/login` and no cookie. Role and email come from `GET /api/me`; the browser never queries Supabase tables.
- One helper, `authFetch(path, init)`, adds `Authorization: Bearer <access_token>` (from `supabase.auth.getSession()` on the client; never log or display it), sets `content-type: application/json` on POST, and on 401 signs out and shows the sign-in page; on 403 shows "Your account can't use the console". Chat uses `authFetch` with POST (EventSource can't send headers).
- Chat: `authFetch` with POST to `/api/agents/:slug/chat`; read `response.body` with a `TextDecoder` and parse `data:` lines (EventSource can't POST). On `{done:true}` update the live region; on `truncated` show a "Continue" button.
- Jobs: start → poll `/api/jobs/:id` every 2 s, backing off to 5 s; show progress lines.
- Proposal card: summary, file list, and a diff (current file from `read_repo_file` vs proposed), with +/− markers and colour. Approve needs a confirmation dialog, then shows "Committed: [commit link], deploying…".

## Tests
Unit-test pure helpers (formatting, step splitting in the UI, SSE line parser); Playwright for flows (see `testing-automation`).
