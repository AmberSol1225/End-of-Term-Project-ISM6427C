# Worked examples: Agent Console back end

All three run offline (Node 22, no dependencies): Claude and GitHub are replaced by scripted or in-memory fakes built from the official docs' own examples, so they never spend tokens or touch the repo.

```bash
node knowledge/agent-console-engineer/examples/01-sse-relay.mjs
node knowledge/agent-console-engineer/examples/02-tool-loop.mjs
node knowledge/agent-console-engineer/examples/03-github-atomic-commit.mjs
```

| File | Shows what good looks like |
|---|---|
| `01-sse-relay.mjs` | Netlify Function signature (`Request` in, `Response` out, `config.path`). Calls the Messages API with `stream: true`, buffers SSE across chunk boundaries, relays only `text_delta`s as our own `delta`/`done`/`error` events, ignores `ping` and unknown events, maps an in-stream `overloaded_error` to a friendly error, and stops at a 50 s deadline with `truncated: true`. Proves the API key is sent upstream and never echoed. The input is the official example stream. |
| `02-tool-loop.mjs` | A detailed tool description, the manual loop (assistant content appended unchanged, one `tool_result` per `tool_use`, results first, `is_error: true` on failure, same `tools` each turn) and a max-turns cap that stops a runaway loop. |
| `03-github-atomic-commit.mjs` | Approve flow: get ref → get commit → create tree with `base_tree` → create commit with one parent → `PATCH` ref with `force: false`. Proves: two files change in one commit and others stay; a proposal made on an old `main` is refused before writing; a race at the last step is refused by the fast-forward rule. |

Verified output (2026-12-14):
```
relayed text: "Hello!" | done: { stopReason: 'end_turn', outputTokens: 15, truncated: false }
deadline -> { event: 'done', data: { truncated: true } }
OK 01-sse-relay
tool results sent: [ { id: 'toolu_1', is_error: false }, { id: 'toolu_2', is_error: true } ]
runaway loop -> max_turns after 3 turns
OK 02-tool-loop
committed [ 'GET /git/ref/heads/main', 'GET /git/commits/…', 'POST /git/trees', 'POST /git/commits', 'PATCH /git/refs/heads/main' ]
moved main -> stale | calls: 1
race -> stale
OK 03-github-atomic-commit
```

Not verified here: the exact `anthropic-version` header value (`2023-06-01` is the long-standing value; the pages read did not restate it) and which `X-GitHub-Api-Version` to pin (see `docs/04-…`). The fake GitHub returns 422 for a non-fast-forward; real GitHub may answer 409 or 422, and the code handles both.
