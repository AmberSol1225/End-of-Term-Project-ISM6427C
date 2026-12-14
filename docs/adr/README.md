# Architecture decision records

Format: Michael Nygard's ADRs (Status, Context, Decision, Consequences), at most one or two pages, as described in the `architecture-and-adrs` skill and `knowledge/software-architect/docs/01-architecture-decision-records.md`. Numbers are never reused. Changes to 0001–0004 (decisions D1–D4) need the project lead.

| # | Title | Status |
|---|---|---|
| [0001](0001-netlify-functions-only-server-code.md) | Netlify Functions are the only server code (D1) | accepted |
| [0002](0002-approve-commits-straight-to-main.md) | Approve commits straight to main (D2) | accepted |
| [0003](0003-netlify-free-plan.md) | Stay on the Netlify Free plan (D3) | accepted |
| [0004](0004-fine-grained-github-token.md) | Fine-grained personal access token for GitHub (D4) | accepted |
| 0005 | *Reserved.* "Ingredient recipe endpoint" exists only as a worked example in `knowledge/software-architect/examples/adr/`; it is not a project decision. | — |
| [0006](0006-internal-background-job-run-route.md) | Internal background job-run route `/api/agent-job-run` | proposed |
| [0007](0007-build-gate-before-publish.md) | Build gate before publish | proposed (blocked by security review) |
| [0008](0008-function-file-naming.md) | Function file naming | proposed |

Security review of 0006 and 0007, and of the approve and login risks: [`../security-review-2026-12-14.md`](../security-review-2026-12-14.md).

Lint: `node knowledge/software-architect/examples/02-adr-lint.mjs docs/adr`.
