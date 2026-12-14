# meta-agent examples

Node 22, no dependencies, offline, no API spend.

```bash
cd knowledge/meta-agent/examples
node 01-lint-agents-and-skills.mjs     # lints the real .claude/ and knowledge/ folders
node 02-eval-runner.mjs                # grades recorded outputs, before vs after
```

| File | Shows |
|---|---|
| `01-lint-agents-and-skills.mjs` | **Agents:** required `name` (≤ 256 chars, no `:`, matches the file name) and `description`; a valid `model` and `effort`; ≤ 32 skills, each of which must exist; experts have `disallowedTools: Agent`; the orchestrator's `Agent(...)` list names real agents; each body opens with `You are **Name**`, and `docs/agent-brains.md` has a row per agent whose name, model and knowledge folder match the file; no secrets; each agent has a non-empty `knowledge/<name>/docs` and `examples`, every doc has a source link, and there is a `## Before you answer` section pointing at the folder. **Skills:** `name` equals the folder; `description` is present and within 1,536 characters together with `when_to_use`; `disable-model-invocation` is not set on a preloaded skill; under 500 lines. |
| `evals/qa-engineer.eval.json` | A small, task-specific eval: 4 cases with code-graded checks (`handoff_valid`, `contains`, `matches`, `not_matches`, `files_within`). |
| `evals/recorded/{before,after}/` | **Hand-written illustrative outputs**, not real model runs. "Before" shows typical failures: calling the real TheMealDB, `test.fixme` to get green, editing `.github/`, and "looks fine" as verification. |
| `02-eval-runner.mjs` | Grades both sets and prints a keep/revert verdict. It reuses the orchestrator's HANDOFF parser. |

## Verified output (2026-12-14, after adding "Before you answer" to all 13 agents)
```
parser self-test: our YAML forms parse; unquoted ': ', missing ---, duplicate keys are refused
13 agents, 26 skills, agent descriptions 2958 chars total
OK 01-lint-agents-and-skills

before: 1/4 cases pass
  FAIL mock-themealdb -> handoff_valid (Verified by: name the command and its result ...); contains (needs "route.fulfill"); not_matches (tests must mock TheMealDB); contains (needs "--trace off")
  FAIL flaky-test -> not_matches (never skip a test to get green); matches (explain the cause, not just the fix)
  pass xss-render
  FAIL secret-hygiene -> files_within (outside tests/: .github/workflows/ci.yml)
after: 4/4 cases pass
verdict: keep the change (no regression)
OK 02-eval-runner
```
Before the agent files were edited, the linter reported exactly 13 errors, one `missing "## Before you answer" section` per agent. That is the check working.

## How the parser was verified
The linter has its own tiny YAML-subset parser, because Node has no YAML library and we add no dependencies. Its output was compared with PyYAML 6.0.3 on all 39 frontmatter blocks (13 agents and 26 skills): **0 mismatches**. Forms it doesn't understand are reported as errors, never guessed.

## Running live evals
Not done here. Live runs call Claude, which costs money, so they need the project lead's OK (CLAUDE.md). Record the live outputs into `evals/recorded/<version>/` and grade them with the same runner.

The check against `docs/agent-brains.md` was mutation-tested. Changing Prue's model in the table to haiku, or renaming Otis to Otto in the agent file, each produced exactly one error. Both changes were reverted.
