# Streaming with server-sent events

Source (read 2026-12-14): https://platform.claude.com/docs/en/build-with-claude/streaming

- Set `"stream": true`; the API answers with SSE.
- Event flow: `message_start` → for each content block: `content_block_start`, any number of `content_block_delta`, `content_block_stop` → one or more `message_delta` → `message_stop`.
- `ping` events can appear anywhere.
- Errors can arrive **inside** the stream, e.g.
  ```
  event: error
  data: {"type": "error", "error": {"type": "overloaded_error", "message": "Overloaded"}}
  ```
  ("would normally correspond to an HTTP 529 in a non-streaming context").
- "new event types may be added, and your code should handle unknown event types gracefully."
- Delta types: `text_delta` (`delta.text`), `input_json_delta` (`delta.partial_json`, partial JSON strings for a tool's input; parse once at `content_block_stop`), `thinking_delta`, `signature_delta`.
- `message_delta` carries `delta.stop_reason` and cumulative `usage.output_tokens`.

Official example stream (abridged from the page):
```
event: message_start
data: {"type": "message_start", "message": {"id": "msg_...", "type": "message", "role": "assistant", "content": [], "model": "claude-opus-5-5", "stop_reason": null, "stop_sequence": null, "usage": {"input_tokens": 25, "output_tokens": 1}}}

event: content_block_start
data: {"type": "content_block_start", "index": 0, "content_block": {"type": "text", "text": ""}}

event: ping
data: {"type": "ping"}

event: content_block_delta
data: {"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": "Hello"}}

event: content_block_delta
data: {"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": "!"}}

event: content_block_stop
data: {"type": "content_block_stop", "index": 0}

event: message_delta
data: {"type": "message_delta", "delta": {"stop_reason": "end_turn", "stop_sequence":null}, "usage": {"output_tokens": 15}}

event: message_stop
data: {"type": "message_stop"}
```

## In our chat function
Netlify sync functions stop at 60 s (streamed responses too). Relay only text deltas to the browser as our own small SSE events (`delta`, `done`, `error`), stop reading at ~50 s and send `done` with `truncated: true` so the UI can offer "Continue as a background job". See `../examples/01-sse-relay.mjs`.
