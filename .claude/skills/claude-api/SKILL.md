---
name: claude-api
description: How the Agent Console calls the Claude API from Netlify Functions with the official TypeScript SDK, covering model ids, effort, SSE streaming, the manual tool loop with strict tools, refusal handling, fallbacks and token budgets. Use when writing or reviewing any code that calls Claude.
---

# Claude API (from Netlify Functions only)

Background: `docs/04-agent-console-and-security.md` §4.3–4.4. Live docs: https://platform.claude.com/docs/en/api/messages/create , /build-with-claude/streaming , /agents-and-tools/tool-use/overview , /build-with-claude/effort . If anything here conflicts with the live docs, the live docs win: check before changing request shapes.

## Rules
1. `@anthropic-ai/sdk` only; `new Anthropic()` reads `ANTHROPIC_API_KEY` from `process.env`. **Never** in browser code.
2. Models: alias `opus` → `claude-opus-5-5` (default), `sonnet` → `claude-sonnet-5-5`, `haiku` → `claude-haiku-5-5`, `inherit` → `claude-opus-5-5`. Use exact ids, no date suffix; accept only ids on this allow-list.
3. **Effort, not thinking budgets:** `output_config: { effort: "low" | "medium" | "high" | ... }`. Opus 5.5's default is `medium`, so set it explicitly. Chat: `low`; proposal jobs: `medium`–`high`. Do **not** send `thinking: {type:"disabled"}` or `budget_tokens` (400 on Opus 5.5).
4. No assistant prefill. No forced `tool_choice` (`any`/`tool`) on Opus 5.5 / Sonnet 5.5 (400). Use `auto`, clear instructions and `strict: true` tools.
5. Always check `stop_reason` before using content: `end_turn`, `tool_use`, `max_tokens` (offer "Continue"), `refusal` (show a polite message; nothing to commit).
6. Opus 5.5 code: opt into server-side fallbacks (`betas: ["server-side-fallback-2026-07-01"]`, `fallbacks: "default"`) unless the team decides otherwise. Check that the beta is still current in the docs.
7. Stream anything with large `max_tokens` (SDK timeouts).
8. The client sends visible history only. The server trims it, and **never accepts a system prompt, model or tools from the browser**.

## Chat (streaming SSE)
```ts
const stream = client.messages.stream({
  model, max_tokens: 8000, system: agent.systemPrompt,
  output_config: { effort: "low" }, messages: trimmedHistory,
});
for await (const ev of stream) {
  if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") send({ text: ev.delta.text });
  if (Date.now() - start > 50_000) { stream.abort(); send({ done: true, truncated: true }); break; }
}
const final = await stream.finalMessage(); // usage.input_tokens / output_tokens → daily budget
```

## Tool loop (jobs)
- Tools: `list_repo_files`, `read_repo_file`, `propose_changes`, each with `strict: true`, `additionalProperties: false` and `required`.
- Loop while `stop_reason === "tool_use"`. Run the tool calls, then return **all** `tool_result` blocks for that turn in **one** user message; use `is_error: true` on failures ("path not allowed").
- Append `response.content` (whole blocks, including thinking blocks) to history unchanged.
- Re-validate every tool input on the server, even with `strict`.
- Cap: 15 tool turns, `max_tokens` about 16k per call, plus the daily token budget.

## Cost
Pricing per million tokens (input/output): Opus 5.5 $4/$20, Sonnet 5.5 $2/$10, Haiku 5.5 $0.10/$0.50. Keep the key in its own Claude Console workspace with a monthly spend limit.

## Tests
Mock the SDK (`vi.mock("@anthropic-ai/sdk")`); never call the real API in CI.
