# orchestrator examples

Node 22, no dependencies, offline. `01` reads the real agent list from `.claude/agents/`.

```bash
cd knowledge/orchestrator/examples
node 01-plan-check.mjs            # or: node 01-plan-check.mjs path/to/plan.json
node 02-handoff-router.mjs
```

| File | Shows |
|---|---|
| `plan-fridge-feature.json` | A good plan: one owner per task, `mayChange` paths, `dependsOn`, and `doneWhen` acceptance criteria. Design, flow and ADR start together. Security and QA gates come after the code. |
| `01-plan-check.mjs` | Validates a plan: owners exist and the orchestrator owns no tasks; no missing dependencies or cycles; **files are disjoint inside each parallel wave**; every `netlify/` change has a later security-expert review; every code change has a later qa-engineer task. It prints the waves to launch, each wave being one turn of parallel Agent calls. |
| `handoffs/*.txt` | Three good HANDOFF blocks: `needs-review` with two requests for other experts, `done` with nothing needed, and `blocked` waiting on UX copy. |
| `02-handoff-router.mjs` | Parses HANDOFF blocks and checks the six fields, the status vocabulary, real verification ("command -> result"), and that "Needs from others" names real agents. It then turns those requests into the next delegations, or escalates to the lead. |

## Verified output (2026-12-14)
```
caught: same file in one wave -> wave 1: "docs/ux/fridge.md" is changed by both design and flow; run them in sequence
caught: cycle -> dependency cycle among: adr, fn, lib, ui, sec, qa, a11y
caught: unknown owner -> fn: unknown owner "devops-wizard"
caught: no security review -> fn: changes netlify/ but no security-expert task reviews it
caught: qa runs too early -> design: changes code but no qa-engineer task verifies it afterwards
caught: orchestrator owning work -> flow: the orchestrator delegates; it does not own tasks
wave 1 (3 in parallel): adr=software-architect, design=ui-designer-apple-liquid-glass, flow=ux-designer-apple-hig
wave 2 (2 in parallel): fn=netlify-engineer, lib=mealdb-api-expert
wave 3 (2 in parallel): ui=frontend-engineer, sec=security-expert
wave 4 (2 in parallel): qa=qa-engineer, a11y=ux-designer-apple-hig
OK 01-plan-check

caught: no block -> no HANDOFF block (it must be the last thing in the reply)
caught: bad status -> Status "finished" must be one of done, blocked, needs-review
caught: done but not run -> Status "done" needs real verification, not "not run"
caught: vague verification -> Verified by: name the command and its result (ground truth), e.g. 'npm test -> 12 passed'
caught: unknown helper -> Needs from others: unknown agent "devops-wizard"
caught: missing field -> missing "Changed files:"
ok   netlify-engineer: needs-review, 1 file(s), 2 request(s)
ok   mealdb-api-expert: done, 2 file(s), 0 request(s)
ok   frontend-engineer: blocked, 2 file(s), 1 request(s)
next -> security-expert: review input limits and that the key never reaches the response
next -> qa-engineer: add e2e coverage for the empty and 502 states
next -> ux-designer-apple-hig: empty-state title and body copy for zero results
OK 02-handoff-router
```

## Bugs the checks caught while writing these
- The verification check first used `/OK/i`, which matched the "ok" inside "lo**ok**s good". It now needs `OK` as a whole word, or `->`, `passed`, `failed` or `exit N`.
- Importing the agent list from `01` re-ran `01`'s self-test. The CLI part now runs only when the file is executed directly.

## How to use this in a real session
1. Write the plan as JSON (or the same fields in prose) and run `01-plan-check.mjs` on it before delegating.
2. Launch each wave as parallel Agent calls. Every prompt uses the template `Task · Why · Inputs · You may change / Do not change · Done when · Return: HANDOFF`, and tells the expert to read `knowledge/<agent>/` first.
3. Paste returned hand-offs into `handoffs/`, or run the parser on them, and route `next`. Anything under `escalate` goes to the project lead.

The plan is a worked example. The paths under `public/`, `netlify/` and `tests/` don't exist yet.
