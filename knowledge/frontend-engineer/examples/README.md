# Frontend engineer: worked examples

| # | Files | What good looks like | Source |
|---|---|---|---|
| 1 | `public/chat-client.mjs`, `01-sse-client.mjs` | The console chat client: `POST /api/agents/:slug/chat` (the slug is checked against `^[a-z0-9-]{1,64}$` before any fetch), then `response.body.pipeThrough(new TextDecoderStream())`, then a `reader.read()` loop that yields SSE events. Events split across chunks, even in the middle of a UTF-8 character ("Lechón"), are reassembled. A Stop button aborts through `AbortController` and keeps the partial text. A 401 or 5xx becomes friendly copy. It runs in Node with no browser. | [MDN Using readable streams](https://developer.mozilla.org/en-US/docs/Web/API/Streams_API/Using_readable_streams), [MDN AbortController](https://developer.mozilla.org/en-US/docs/Web/API/AbortController) |
| 2 | `public/chat.html`, `public/app.mjs`, `public/render.mjs`, `02-chat-page-check.mjs` | An allow-list renderer: paragraphs, `**bold**`, `` `code` ``, `- ` lists, built only from DOM nodes. A reply containing `<img onerror>` and `<script>` stays visible text, and nothing executes. The strict CSP `script-src 'self'` produces no violations. A server error shows no stack trace. | [MDN innerHTML (security)](https://developer.mozilla.org/en-US/docs/Web/API/Element/innerHTML) |

## Commands and verified output (2026-12-14)
```
node 01-sse-client.mjs
parser: 20 chunks of 7 bytes -> 3 events, comment skipped
client: "Lechón asado" (UTF-8 split across chunks survived)
abort: stopped after "Lechón "
bad agent slug rejected before fetch
errors: 401 and 502 mapped to friendly messages
OK 01-sse-client

node 02-chat-page-check.mjs
reply: 2 list items, <strong>, <code>; hostile HTML shown as text; window.pwned undefined
error: "The assistant is unavailable right now. Try again in a minute."
CSP: script-src 'self' only, no violations
OK 02-chat-page-check
```

**What the check caught.** In the first version, `chat.html` had its code in an inline `<script type="module">`. The page's own CSP (`script-src 'self'`) blocked it, so nothing ran and the check timed out. That is exactly what would happen in production under our `netlify.toml` CSP. Page code now lives in `public/app.mjs`. **Rule: no inline scripts anywhere in `public/`.**

## Browser support (checked 2026-12-14 against MDN browser-compat data, bcd 8.1.13)
- `TextDecoderStream`: Safari on iOS 14.5+, Chrome Android 71+. Safe to use.
- `for await` over a `ReadableStream` (`api.ReadableStream.@@asyncIterator`): **Safari on iOS 27+ only** (released 2026-09-14). The client therefore uses the `reader.read()` loop instead, which works on every iPhone we support. In Node, the tests run the same loop.

## Not verified here
- On a real iPhone: the chat stream through Netlify's production response buffering. Run the device checklist.
