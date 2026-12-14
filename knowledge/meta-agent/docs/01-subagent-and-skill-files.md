# Subagent and skill file rules (Claude Code docs)

Sources (read 2026-12-14):
- Subagents: https://code.claude.com/docs/en/sub-agents
- Skills: https://code.claude.com/docs/en/skills

## Subagent files (`.claude/agents/<name>.md`)
- The YAML frontmatter defines the agent; "the body becomes the system prompt". A subagent gets that prompt "plus basic environment details like the working directory, not the Claude Code system prompt".
- **Required fields:** `name` ("Unique identifier of at most 256 characters"; it "can't contain `:`"; "the filename doesn't have to match", but our rule is that it does) and `description` ("When Claude should delegate to this subagent").
- **Optional fields used here:**
  - `tools`: if omitted, the agent inherits every tool. If no entry resolves to a tool, the agent "usually fails to launch".
  - `disallowedTools`: "removed from inherited or specified list". Our experts set `Agent`.
  - `model`: `sonnet`, `opus`, `haiku`, `fable`, a full model ID, or `inherit`.
  - `skills`: "The full skill content is injected, not only the description", up to "the first 32 distinct names".
  - `effort`: `low`, `medium`, `high`, `xhigh` or `max`.
  - `color`.
- **Other fields:** `permissionMode`, `maxTurns`, `autoCompactWindow`, `mcpServers`, `hooks`, `memory`, `background`, `omitClaudeMd`, `isolation`, `initialPrompt`.
- `Agent(a, b)` in `tools` restricts which subagent types can be spawned, but "only to an agent running as the main thread with `claude --agent`".
- **Descriptions:** keep the combined set "within the 15,000-token description budget". "Write descriptions that single out one subagent". Add "use proactively" to encourage automatic delegation.

## Skill files (`.claude/skills/<name>/SKILL.md`)
- Every skill needs YAML frontmatter plus Markdown instructions. `name` "defaults to the directory name"; our rule is that it equals the directory name.
- `description` is "Recommended". "Put the key use case first: the combined `description` and `when_to_use` text is truncated at 1,536 characters in the skill listing."
- `disable-model-invocation: true` stops automatic loading **and** stops the skill being preloaded into subagents. Never set it on a skill listed in an agent's `skills:`.
- `user-invocable: false` hides a skill from the `/` menu (background knowledge).
- Other fields: `allowed-tools`, `context: fork`, `agent`, `paths`.
- "Keep `SKILL.md` under 500 lines. Move detailed reference material to separate files."
- The skill listing has a character budget ("1% of the model's context window"). When it overflows, descriptions are dropped. That is one more reason to keep descriptions short and specific.

## Our extra house rules (CLAUDE.md, the agent-definitions skill)
- Experts have `disallowedTools: Agent`. Only the orchestrator delegates.
- Every name in `skills:` must exist in `.claude/skills/`.
- Every agent has `knowledge/<name>/docs/` and `examples/`, and a `## Before you answer` section telling it to read that folder first.
- Agent and skill files never contain secrets or model IDs that would go stale.
- The linter is `examples/01-lint-agents-and-skills.mjs`.
