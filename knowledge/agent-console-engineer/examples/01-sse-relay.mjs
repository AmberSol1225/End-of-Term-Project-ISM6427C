// A Netlify Function (modern Request/Response signature) that calls the Claude
// Messages API with stream:true and relays ONLY text to the browser as small SSE
// events, with a deadline under Netlify's 60 s limit. Runs offline: fetch is mocked
// with the official example stream from
// https://platform.claude.com/docs/en/build-with-claude/streaming
import assert from "node:assert/strict";

export function parseSSE(buffer) {           // returns [events, rest]
  const events = []; const parts = buffer.split("\n\n"); const rest = parts.pop();
  for (const block of parts) {
    let event = "message", data = "";
    for (const line of block.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) data += line.slice(5).trim();
    }
    if (data) events.push({ event, data: JSON.parse(data) });
  }
  return [events, rest];
}

export function makeChatHandler({ fetchImpl = fetch, env = process.env, deadlineMs = 50_000, now = Date.now } = {}) {
  return async function handler(req) {
    const { messages, system } = await req.json();
    const upstream = await fetchImpl("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: "claude-sonnet-5-5", max_tokens: 2048, stream: true, system, messages }),
    });
    if (!upstream.ok) return Response.json({ error: "The agent is unavailable. Try again." }, { status: 502 });
    const started = now(); const enc = new TextEncoder(); const dec = new TextDecoder();
    const body = new ReadableStream({
      async start(controller) {
        const send = (event, obj) => controller.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(obj)}\n\n`));
        let buf = "", stop = null, usage = 0;
        for await (const chunk of upstream.body) {
          buf += dec.decode(chunk, { stream: true });
          const [events, rest] = parseSSE(buf); buf = rest;
          for (const { event, data } of events) {
            if (event === "content_block_delta" && data.delta.type === "text_delta") send("delta", { text: data.delta.text });
            else if (event === "message_delta") { stop = data.delta.stop_reason; usage = data.usage?.output_tokens ?? usage; }
            else if (event === "error") { send("error", { message: "The agent hit an error. Try again." }); controller.close(); return; }
            // ping, message_start, content_block_start/stop, unknown types: ignored on purpose
          }
          if (now() - started > deadlineMs) { send("done", { truncated: true }); controller.close(); return; }
        }
        send("done", { stopReason: stop, outputTokens: usage, truncated: false });
        controller.close();
      },
    });
    return new Response(body, { headers: { "content-type": "text/event-stream", "cache-control": "no-store" } });
  };
}
export const config = { path: "/api/agents/:slug/chat", method: "POST" };

// ---- offline proof ----
const OFFICIAL = `event: message_start
data: {"type": "message_start", "message": {"id": "msg_1nZdL29xx5MUA1yADyHTEsnR8uuvGzszyY", "type": "message", "role": "assistant", "content": [], "model": "claude-opus-5-5", "stop_reason": null, "stop_sequence": null, "usage": {"input_tokens": 25, "output_tokens": 1}}}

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

`;
function streamOf(text, chunk = 37) {       // split at awkward places to test buffering
  return new ReadableStream({ start(c) { for (let i = 0; i < text.length; i += chunk) c.enqueue(new TextEncoder().encode(text.slice(i, i + chunk))); c.close(); } });
}
async function run(sse, opts = {}) {
  let sentHeaders;
  const fetchImpl = async (url, init) => { sentHeaders = init.headers; return new Response(streamOf(sse), { status: 200 }); };
  const handler = makeChatHandler({ fetchImpl, env: { ANTHROPIC_API_KEY: "test-key-not-real" }, ...opts });
  const res = await handler(new Request("http://x/api/agents/wren/chat", { method: "POST", body: JSON.stringify({ messages: [{ role: "user", content: "Hello" }] }) }));
  const [events] = parseSSE(await res.text());
  return { events, sentHeaders, res };
}

const ok = await run(OFFICIAL);
const text = ok.events.filter((e) => e.event === "delta").map((e) => e.data.text).join("");
console.log("relayed text:", JSON.stringify(text), "| done:", ok.events.at(-1).data);
assert.equal(text, "Hello!");
assert.deepEqual(ok.events.at(-1).data, { stopReason: "end_turn", outputTokens: 15, truncated: false });
assert.equal(ok.sentHeaders["x-api-key"], "test-key-not-real");          // key only server-side
assert.ok(!JSON.stringify(ok.events).includes("test-key"));               // never echoed

const err = await run('event: error\ndata: {"type": "error", "error": {"type": "overloaded_error", "message": "Overloaded"}}\n\n');
console.log("in-stream error ->", err.events);
assert.equal(err.events[0].event, "error");

let t = 0; const slow = await run(OFFICIAL, { now: () => (t += 20_000), deadlineMs: 50_000 });
console.log("deadline ->", slow.events.at(-1));
assert.equal(slow.events.at(-1).data.truncated, true);
console.log("OK 01-sse-relay");
