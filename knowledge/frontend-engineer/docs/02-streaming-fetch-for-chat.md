# Reading a streamed response (console chat)

Sources (read 2026-12-14):
- MDN, Using readable streams: https://developer.mozilla.org/en-US/docs/Web/API/Streams_API/Using_readable_streams
- MDN, AbortController: https://developer.mozilla.org/en-US/docs/Web/API/AbortController

## Facts
- **Readers:** `response.body` is a `ReadableStream`.
  - `body.getReader()` "creates a reader and locks it to the stream — no other reader may read this stream until this reader is released".
  - `reader.read()` resolves `{ value: chunk, done: false }`, or `{ value: undefined, done: true }` when the stream closes.
- **Async iteration:** "There is another even simpler way to consume a `fetch()`, which is to iterate the returned `response.body` using the `for await...of` syntax", because a `ReadableStream` is an async iterable.
- **Decoding:** chunks are bytes (`Uint8Array`). Decode with `pipeThrough(new TextDecoderStream())`, or with `TextDecoder.decode(chunk, { stream: true })`, so a multi-byte character split across two chunks (such as "ñ" in "Lechón") is not corrupted.
- **Cancelling:** `AbortController.abort()` "Aborts an asynchronous operation before it has completed. This is able to abort fetch requests, consumption of any response bodies, and streams." Pass `{ signal: controller.signal }` to `fetch`.
- **Browser support (MDN browser-compat data, checked 2026-12-14):** async iteration of `ReadableStream` shipped in Safari on iOS only in **version 27** (2026-09-14), so we use the `getReader()` loop. `TextDecoderStream` is supported from iOS 14.5.
- `AbortController` has been Baseline "Widely available" since March 2019 (MDN), including Safari on iOS 12.2+.

## Why not `EventSource`?
`EventSource` only does GET and cannot send a JSON body. The chat needs `POST /api/agents/:slug/chat` with the conversation, so we read the SSE format ourselves over `fetch`. The wire format, which the server relays from Claude's stream, is documented in the agent-console-engineer's knowledge `docs/02-streaming-sse-events.md`:
```
event: delta
data: {"text":"Hel"}

event: done
data: {"stop_reason":"end_turn"}
```
Events end with a blank line. One network chunk can hold several events, or a fraction of one.

## Client contract
- `streamChat({ messages, signal, onDelta, onDone, onError })`:
  - `onDelta(text)` for each `delta` event;
  - `onDone(info)` once at the end (`info.truncated` when the server hit its ~50 s deadline);
  - `onError(message)` with a friendly string, never a raw status or stack trace.
- A **Stop** button calls `controller.abort()`. The partial text stays on screen, labelled "Stopped".
- The reply is added to an `aria-live="polite"` region, **one announcement per finished paragraph**, not per token. Screen readers would otherwise repeat fragments.
