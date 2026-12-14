// Example 1 (Node): unit-test the browser chat client without a browser or network.
// Proves (getReader loop, works on iOS < 27): events split mid-line and mid-UTF-8 character are reassembled; comments ignored;
// AbortController stops the stream; non-OK and 401 responses become friendly messages.
// Run: node 01-sse-client.mjs
import assert from "node:assert/strict";
import { sseEvents, streamChat } from "./public/chat-client.mjs";

const enc = new TextEncoder();
const wire = 'event: delta\ndata: {"text":"Lechón "}\n\n: keep-alive\n\nevent: delta\ndata: {"text":"asado"}\n\nevent: done\ndata: {"stop_reason":"end_turn"}\n\n';
const bytes = enc.encode(wire);
// Split into 7-byte chunks: this cuts "ó" (2 bytes in UTF-8) and every line in awkward places.
const chunks = []; for (let i = 0; i < bytes.length; i += 7) chunks.push(bytes.slice(i, i + 7));
const byteStream = (parts, { delayMs = 0, signal } = {}) => new ReadableStream({
  async pull(c) {
    if (signal?.aborted) return c.error(new DOMException("aborted", "AbortError"));
    if (!parts.length) return c.close();
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    c.enqueue(parts.shift());
  },
});
const fakeFetch = (opts = {}) => async (url, init) => {
  assert.equal(url, "/api/agents/ux-designer-apple-hig/chat"); assert.equal(init.method, "POST");
  if (opts.status) return new Response("nope", { status: opts.status });
  return new Response(byteStream([...chunks], { delayMs: opts.delayMs, signal: init.signal }), { headers: { "content-type": "text/event-stream" } });
};

// 1. Raw parser
const evs = []; for await (const e of sseEvents(byteStream([...chunks]).pipeThrough(new TextDecoderStream()))) evs.push(e);
assert.deepEqual(evs.map((e) => e.event), ["delta", "delta", "done"]);
console.log(`parser: ${chunks.length} chunks of 7 bytes -> ${evs.length} events, comment skipped`);

// 2. Full client: text reassembled exactly, including the accented character
let text = "", done;
await streamChat({ agent: "ux-designer-apple-hig", messages: [{ role: "user", content: "hi" }], fetchImpl: fakeFetch(), onDelta: (t) => (text += t), onDone: (d) => (done = d), onError: assert.fail });
assert.equal(text, "Lechón asado"); assert.equal(done.stop_reason, "end_turn");
console.log(`client: "${text}" (UTF-8 split across chunks survived)`);

// 3. Stop button: abort mid-stream keeps the partial text and reports stopped
const ctl = new AbortController(); let partial = "", result;
const p = streamChat({ agent: "ux-designer-apple-hig", messages: [], signal: ctl.signal, fetchImpl: fakeFetch({ delayMs: 5 }), onDelta: (t) => (partial += t), onDone: (d) => (result = d), onError: assert.fail });
setTimeout(() => ctl.abort(), 30);
await p;
assert.equal(result.stopped, true); assert.ok(partial.length < "Lechón asado".length);
console.log(`abort: stopped after "${partial}"`);

// 4. Errors become friendly copy, never status codes
for (const [status, want] of [[401, "Your session ended. Sign in again."], [502, "The assistant is unavailable right now. Try again in a minute."]]) {
  let msg; await streamChat({ agent: "ux-designer-apple-hig", messages: [], fetchImpl: fakeFetch({ status }), onDelta: assert.fail, onDone: assert.fail, onError: (m) => (msg = m) });
  assert.equal(msg, want); assert.ok(!/\d{3}/.test(msg));
}
// 5. A bad agent slug never reaches fetch (no path tricks like "../login")
{ let msg; await streamChat({ agent: "../login", messages: [], fetchImpl: () => assert.fail("fetch called"), onDelta: assert.fail, onDone: assert.fail, onError: (m) => (msg = m) });
  assert.equal(msg, "Choose an agent first."); console.log("bad agent slug rejected before fetch"); }
console.log("errors: 401 and 502 mapped to friendly messages");
console.log("OK 01-sse-client");
