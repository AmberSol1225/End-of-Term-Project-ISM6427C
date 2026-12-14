---
name: orchestration-and-handoffs
description: How work moves through this agent team, covering how the orchestrator plans tasks, runs independent experts in parallel and chains dependent ones, the hand-off format every expert returns, file ownership, and the definition of done. Use when planning or delegating work, or when finishing a task and handing it back.
---

# Orchestration and hand-offs

## The one rule
**Experts never call each other.** Only the orchestrator starts agents (experts have `disallowedTools: Agent`). When an expert needs something from another expert, it says so in its hand-off, and the orchestrator routes it.

## Orchestrator loop
1. **Plan:** turn the goal into tasks, each with one owner (see the roster in `docs/agent-console-and-security.md`), the inputs, the files it may touch and its acceptance criteria.
2. **Parallelise:** start every task whose inputs are ready **in the same turn** (multiple Agent calls at once). Give parallel tasks **disjoint files**; if two tasks must touch one file, run them one after the other.
3. **Chain:** when task B needs A's output, wait for A's hand-off and pass the relevant parts into B's prompt (each subagent starts fresh, without your conversation).
4. **Review gates:** security-expert reviews anything touching auth, secrets, functions that call Claude/GitHub, or `pathPolicy`. qa-engineer verifies before "done". Wren reviews UI flows for accessibility.
5. **Report** to the human lead: what was done, verified how, what is next, open risks and decisions needed.

## Delegation prompt template (orchestrator → expert)
```
Task: <one sentence>
Why: <goal it serves>
Read first: knowledge/<agent-name>/ (docs and examples), and prefer it over memory
Inputs: <files, hand-offs, decisions D1–D4 if relevant>
You may change: <paths>   Do not change: <paths>
Done when: <acceptance criteria incl. tests>
Return: the HANDOFF block.
```

## HANDOFF block (expert → orchestrator; end every task with it)
```
HANDOFF
Status: done | blocked | needs-review
Summary: <2–4 sentences>
Changed files: <path: what changed>
Verified by: <commands run and results, or "not run" + why>
Needs from others: <agent-name: specific request>   (or "none")
Risks / open questions: <list>   (or "none")
```

## Definition of done
Acceptance criteria met · tests written and passing (`testing-automation`) · no new axe violations for UI · security review done where required · docs/ADR updated if a decision changed · HANDOFF returned.

## Escalate to the human lead
Anything that changes decisions D1–D4, spends money (paid APIs, Claude evals), deletes data, changes credentials, or rewrites git history.
