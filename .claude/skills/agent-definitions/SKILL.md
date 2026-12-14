---
name: agent-definitions
description: How this team's Claude Code subagents are written in .claude/agents/*.md (frontmatter fields, skills wiring, models, personas, tool limits, the no-Agent-tool rule for experts) and how the Agent Console parses them. Use when creating, editing or reviewing an agent file, or the console's agent listing.
---

# Agent definitions

Docs read 2026-12-14: https://code.claude.com/docs/en/sub-agents and https://code.claude.com/docs/en/skills . Team design: `docs/agent-console-and-security.md`.

## File format
```markdown
---
name: mealdb-api-expert            # required; lowercase-hyphen; unique; no ":"; ≤ 256 chars
description: When to delegate to this agent (required; written for the orchestrator)
model: sonnet                      # sonnet | opus | haiku | fable | full id | inherit
effort: high                       # optional
color: green                       # optional display colour
disallowedTools: Agent             # experts must not spawn other agents
skills:                            # full SKILL.md content is preloaded at startup (max 32)
  - themealdb-api
  - project-context
---
First paragraph: who the agent is and their personality (the Agent Console shows it).
Then: responsibilities, how to work, what to hand back.
```
- The opening `---` must be line 1; YAML must parse; `name` + `description` are required, or Claude Code skips the file.
- Field names are exact (camelCase: `disallowedTools`, `maxTurns`). Unknown fields are silently ignored.
- `skills` preloads content. Skills with `disable-model-invocation: true` cannot be preloaded, so none of our skills set it.
- Files are hot-reloaded; no restart needed.

## Team conventions
- **Only the orchestrator has the `Agent` tool.** Every expert sets `disallowedTools: Agent`, so hand-offs always go back through the orchestrator.
- Every agent preloads `project-context`. Experts also preload `orchestration-and-handoffs`, so they know the hand-off format.
- Designers (Sable, Wren) and the curator don't need shell access and use a `tools:` allow-list without Bash.
- Model: opus for hard reasoning and costly mistakes (orchestrator, software-architect, security-expert, agent-console-engineer); haiku for small, well-defined jobs (restaurant-data-curator); sonnet for the rest. The reasons are in `docs/agent-brains.md`; keep that table in step with the `model:` fields.
- Every agent has a first name and a personality in the opening line of its body (`You are **Name**, …`), matching `docs/agent-brains.md`.
- Keep system prompts short and specific; put reusable knowledge in skills, not in agent bodies.
- Never put secrets, tokens or env values in an agent file. The repo may be public.
- Every agent has `knowledge/<name>/docs/` (sourced reference notes) and `knowledge/<name>/examples/` (worked examples that were run). Its body has a `## Before you answer` section, right after the persona, telling it to read that folder first and prefer it over memory. Check all of this with `node knowledge/meta-agent/examples/01-lint-agents-and-skills.mjs`.

## Agent Console parsing
The `agents` function (`GET /api/agents`) reads the bundled `.claude/agents/*.md` at runtime, takes `name`, `model` (resolved: opus → `claude-opus-5-5`, sonnet → `claude-sonnet-5-5`, haiku → `claude-haiku-5-5`, inherit/missing → `claude-opus-5-5`), `description` and the body's first paragraph (personality), and returns them only to signed-in super_admins (no build script, no public file). The body (system prompt) is read at runtime by functions from `included_files`, never shipped to the browser. `tools`, `skills` and `disallowedTools` are Claude Code concepts; the console gives every agent the same fixed tool set (`claude-api`).

## Changes to agents
`.claude/**` is hard-denied in the Agent Console. Agent edits happen only in Claude Code sessions, by the meta-agent, with human review.
