// Fake Claude Messages API (streaming SSE) for end-to-end tests. @anthropic-ai/sdk reads ANTHROPIC_BASE_URL,
// so netlify/lib/claude.ts talks to this server and nothing ever reaches Anthropic or spends tokens.
//
// The reply is scripted by a directive in the latest plain-text user message:
//   (none)                  streams "Hello from the fake agent." in several text deltas, end_turn
//   [[propose:{json}]]      (or [[propose:@name]] for an input registered in `presets`, because the chat body is
//                           capped at 32 KB and some guardrail cases need larger proposals) first call: a propose_changes tool_use with that JSON as input;
//                           after the tool_result comes back: a short text, end_turn
//   [[read:path]]           first call: read_file tool_use; then text
//   [[list:dir]]            first call: list_files tool_use; then text
//   [[fail:529]]            answers with that HTTP status and an Anthropic-shaped error body
// `requests` keeps every request (headers + parsed body) so tests can assert on what the function sent,
// including the tool_result text the model got back.
import { listen, parseJson, sendJson, sleep } from "./util.mjs";

const DIRECTIVE = /\[\[(propose|read|list|fail):([\s\S]*?)\]\]/;

function lastUserText(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role !== "user") continue;
    if (typeof m.content === "string") return m.content;
    if (Array.isArray(m.content)) {
      const t = m.content.filter((b) => b.type === "text").map((b) => b.text).join("");
      if (t) return t;
    }
  }
  return "";
}

const endsWithToolResult = (messages) => {
  const last = messages[messages.length - 1];
  return last?.role === "user" && Array.isArray(last.content) && last.content.some((b) => b.type === "tool_result");
};

export async function startClaude() {
  const requests = [];
  const presets = new Map(); // name -> propose_changes input
  const sse = (res, event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify({ type: event, ...data })}\n\n`);

  const srv = await listen(async (req, res, url, body) => {
    const parsed = parseJson(body);
    requests.push({ method: req.method, path: url.pathname, headers: { ...req.headers }, body: parsed });
    if (req.method !== "POST" || !url.pathname.endsWith("/v1/messages") || !parsed) {
      return sendJson(res, 404, { type: "error", error: { type: "not_found_error", message: "fake claude: unsupported route" } });
    }
    if (!req.headers["x-api-key"] && !req.headers.authorization) {
      return sendJson(res, 401, { type: "error", error: { type: "authentication_error", message: "missing key" } });
    }
    const messages = parsed.messages ?? [];
    const text = lastUserText(messages);
    const d = DIRECTIVE.exec(text);

    if (d && d[1] === "fail") {
      const status = Number(d[2]) || 500;
      return sendJson(res, status, { type: "error", error: { type: status === 529 ? "overloaded_error" : "api_error", message: "fake claude failure" } });
    }

    // Decide what this turn says.
    let blocks; // [{kind:'text', parts:[..]} | {kind:'tool', name, input}]
    let stop = "end_turn";
    if (d && !endsWithToolResult(messages)) {
      const arg = d[2].trim();
      if (d[1] === "propose") {
        const input = arg.startsWith("@") ? presets.get(arg.slice(1)) : parseJson(arg);
        blocks = [{ kind: "text", parts: ["I'll draft that as a proposal. "] }, { kind: "tool", name: "propose_changes", input: input ?? { title: "", summary: "", changes: "not-json" } }];
      } else if (d[1] === "read") {
        blocks = [{ kind: "tool", name: "read_file", input: { path: arg } }];
      } else {
        blocks = [{ kind: "tool", name: "list_files", input: { dir: arg } }];
      }
      stop = "tool_use";
    } else if (endsWithToolResult(messages)) {
      blocks = [{ kind: "text", parts: ["Done. ", "The proposal is waiting ", "for your review."] }];
    } else {
      blocks = [{ kind: "text", parts: ["Hello ", "from the fake ", "agent."] }];
    }

    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", "request-id": "req_fake" });
    sse(res, "message_start", {
      message: { id: "msg_fake", type: "message", role: "assistant", model: parsed.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 12, output_tokens: 1 } },
    });
    let index = 0;
    for (const b of blocks) {
      if (b.kind === "text") {
        sse(res, "content_block_start", { index, content_block: { type: "text", text: "" } });
        for (const p of b.parts) {
          sse(res, "content_block_delta", { index, delta: { type: "text_delta", text: p } });
          await sleep(15);
        }
      } else {
        sse(res, "content_block_start", { index, content_block: { type: "tool_use", id: `toolu_fake_${index}_${requests.length}`, name: b.name, input: {} } });
        const json = JSON.stringify(b.input);
        const mid = Math.max(1, Math.floor(json.length / 2));
        for (const part of [json.slice(0, mid), json.slice(mid)]) {
          if (part) sse(res, "content_block_delta", { index, delta: { type: "input_json_delta", partial_json: part } });
        }
      }
      sse(res, "content_block_stop", { index });
      index++;
    }
    sse(res, "message_delta", { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 24 } });
    sse(res, "message_stop", {});
    res.end();
  });

  return { url: srv.url, requests, presets, close: srv.close };
}
