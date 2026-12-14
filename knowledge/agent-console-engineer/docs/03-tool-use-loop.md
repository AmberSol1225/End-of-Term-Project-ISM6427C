# Tool use: defining tools and running the loop

Sources (read 2026-12-14):
- Define tools: https://platform.claude.com/docs/en/agents-and-tools/tool-use/define-tools (the old `implement-tool-use` URL redirects here)
- Handle tool calls: https://platform.claude.com/docs/en/agents-and-tools/tool-use/handle-tool-calls

## Defining a tool
- `name` must match `^[a-zA-Z0-9_-]{1,128}$`; `description`; `input_schema` (JSON Schema); optional `input_examples`, `strict`, `cache_control`.
- "Provide extremely detailed descriptions. This is by far the most important factor in tool performance." Aim for 3–4+ sentences: what, when (and when not), each parameter, caveats.
- Prefer fewer tools with an `action` parameter; namespace names (`github_read_file`, `mealdb_lookup`); return only high-signal fields.
- Don't ask for the model's reasoning in a parameter (may cause a `reasoning_extraction` refusal); ask for a short explanation instead.

## The loop (client tools)
1. Response has `stop_reason: "tool_use"` and `tool_use` blocks with `id`, `name`, `input`.
2. Run each tool.
3. Next request: previous messages + the response's `content` **unchanged** as an `assistant` message.
4. Add a `user` message with **one `tool_result` per `tool_use`**, even if a tool failed: `{ "type": "tool_result", "tool_use_id": "...", "content": "...", "is_error": true? }`.
5. Send with the same `tools`; repeat while `stop_reason` is `tool_use`.
- `tool_result` blocks must come **first** in that user message; text before them is a 400 error.
- On failure send `is_error: true`; "Claude might then call the tool again ... so limit how many retries your loop allows."

## Console tools we expose (server side only)
`repo_read_file` (allow-listed paths), `repo_list`, `mealdb_lookup`, `propose_change` (stores a proposal in Blobs; never commits). Max 15 tool turns per job. See `../examples/02-tool-loop.mjs`.
