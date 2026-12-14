# Claude Messages API and models

Sources (read 2026-12-14):
- Models overview: https://platform.claude.com/docs/en/about-claude/models/overview (served at /docs/en/models/overview)
- Using the Messages API: https://platform.claude.com/docs/en/build-with-claude/working-with-messages

## Current models (from the overview table)
| Model | API ID / alias | Price in / out per MTok | Default effort | Thinking |
|---|---|---|---|---|
| Claude Fable 5.2 | `claude-fable-5-2` | $8 / $40 | high | adaptive, always on |
| Claude Opus 5.5 | `claude-opus-5-5` | $4 / $20 | medium | adaptive, always on |
| Claude Sonnet 5.5 | `claude-sonnet-5-5` | $2 / $10 | high | adaptive |
| Claude Haiku 5.5 | `claude-haiku-5-5` | from $0.10 / from $0.50 | medium | adaptive |
All four: 1M-token context, 128K max output. The page says: "If you're unsure which model to use, start with Claude Opus 5.5 for most workloads."

Our mapping (agent frontmatter → API): `opus` → `claude-opus-5-5`, `sonnet` → `claude-sonnet-5-5`, `haiku` → `claude-haiku-5-5`. Keep the map in one place (`netlify/lib/models.ts`) so an upgrade is one edit. `GET /v1/models` lists models and their `capabilities` if we ever need to check at runtime.

## Request basics
- `POST https://api.anthropic.com/v1/messages` with headers `x-api-key` (from `ANTHROPIC_API_KEY`), `anthropic-version`, `content-type: application/json`. Never call it from the browser.
- Body: `model`, `max_tokens`, `messages` (alternating `user`/`assistant`), optional top-level `system`.
- A response's `content` is an **array of blocks**; join the `text` blocks for display.
- Check `stop_reason`: `end_turn`, `max_tokens`, `tool_use`, `refusal`, ... "Refusal responses (`stop_reason: "refusal"`) also include a `stop_details` object."

## Prefill is gone on current models
"Whether the API accepts a prefill depends on the model": Claude 4.5 and earlier accept it; "**All other models:** The API returns a 400 error." So never end `messages` with an `assistant` turn. Put format instructions in `system` instead.

## Mid-conversation system messages
A message with `"role": "system"` right after a user turn adds an instruction partway through (supported on the current models listed on that page). It cannot be the first entry. Useful to remind an agent of the path allow-list without breaking the prompt cache.
