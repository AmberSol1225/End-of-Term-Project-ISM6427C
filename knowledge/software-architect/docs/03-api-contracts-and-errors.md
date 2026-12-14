# API contracts and error bodies

Sources (read 2026-12-14):
- Our contract: `.claude/skills/architecture-and-adrs/SKILL.md` (API contracts table)
- RFC 9457 *Problem Details for HTTP APIs* (Proposed Standard, July 2023, obsoletes RFC 7807): https://www.rfc-editor.org/rfc/rfc9457.html

## Our contract
The machine-readable copy is `examples/api-contract.json`, and `examples/01-contract-drift-check.mjs` checks code against it. Every route is JSON over `/api/*`. The chat route streams SSE.

Our error body is `{"error": "<plain message a user can read>", "code": "<stable_snake_case>"}`, sent with the correct HTTP status. Never include stack traces, upstream URLs, keys or internal paths.

## What RFC 9457 says, and why we haven't adopted it (yet)
- A problem detail is a JSON object with the media type `application/problem+json`. Its members are `type` (a URI that defaults to `"about:blank"`), `title`, `status` (a number), `detail` and `instance`, and extensions are allowed.
- `status` is advisory; the HTTP status code itself is what counts.
- Security considerations (§5): problem types must not expose "implementation internals through error messages". We apply the same rule.
- **Our choice:** keep the smaller `{error, code}` shape that the existing tests and UI use. Moving to RFC 9457 would mean `title` ≈ `error`, `type` = a URL per `code`, and a new content type. It would be a contract change, so it needs an ADR. No ADR is proposed; this is noted as an option.

## Rules for changing a contract
1. Write an ADR (Context, Decision, Status, Consequences) that names the route, method, auth and response shape.
2. Update `api-contract.json`, the architecture skill's table, and the tests, in the same change.
3. Run `node knowledge/software-architect/examples/01-contract-drift-check.mjs`. Every `/api/...` string in the code and examples must match a route that is accepted or proposed by an ADR.
4. Stay backward-compatible where you can. A field the UI already reads is never renamed silently.
