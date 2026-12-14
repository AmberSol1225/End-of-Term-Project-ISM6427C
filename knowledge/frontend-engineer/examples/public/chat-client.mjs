// Browser chat client: POST /api/agents/:slug/chat (contract in .claude/skills/architecture-and-adrs), read the SSE stream over fetch, cancel with AbortController.
// Works unchanged in Node 18+ (fetch, ReadableStream, TextDecoderStream are globals) for unit tests.
// Docs: knowledge/frontend-engineer/docs/02-streaming-fetch-for-chat.md

/** Split a text stream into SSE events {event, data}. Handles events split across chunks.
 *  Uses getReader(), not `for await` over the stream: async iteration of ReadableStream only
 *  reached Safari on iOS in version 27 (MDN browser-compat data, read 2026-12-14). */
export async function* sseEvents(textStream) {
  const reader = textStream.getReader();
  let buf = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      buf += value.replace(/\r\n/g, "\n");
      let end;
      while ((end = buf.indexOf("\n\n")) !== -1) {
        const block = buf.slice(0, end); buf = buf.slice(end + 2);
        let event = "message"; const data = [];
        for (const line of block.split("\n")) {
          if (line.startsWith(":")) continue;               // comment / keep-alive
          const i = line.indexOf(":"); const field = i === -1 ? line : line.slice(0, i);
          const val = i === -1 ? "" : line.slice(i + 1).replace(/^ /, "");
          if (field === "event") event = val; else if (field === "data") data.push(val);
        }
        if (data.length) yield { event, data: data.join("\n") };
      }
    }
  } finally {
    reader.releaseLock();
  }
}

export async function streamChat({ agent, messages, signal, onDelta, onDone, onError, fetchImpl = fetch }) {
  try {
    if (!/^[a-z0-9-]{1,64}$/.test(agent ?? "")) return onError("Choose an agent first.");
    const res = await fetchImpl(`/api/agents/${agent}/chat`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ messages }), signal, credentials: "same-origin",
    });
    if (res.status === 401) return onError("Your session ended. Sign in again.");
    if (!res.ok || !res.body) return onError("The assistant is unavailable right now. Try again in a minute.");
    const text = res.body.pipeThrough(new TextDecoderStream()); // keeps multi-byte chars intact across chunks
    for await (const { event, data } of sseEvents(text)) {
      if (event === "delta") onDelta(JSON.parse(data).text);
      else if (event === "done") return onDone(JSON.parse(data));
      else if (event === "error") return onError(JSON.parse(data).message || "The assistant stopped with an error.");
    }
    onDone({ truncated: true });           // stream closed without "done"
  } catch (err) {
    if (err?.name === "AbortError") return onDone({ stopped: true });
    onError("Connection lost. Your message was not lost: try again.");
  }
}
