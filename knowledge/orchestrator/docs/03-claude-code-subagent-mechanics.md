# Claude Code subagent mechanics that affect orchestration

Source (read 2026-12-14): https://code.claude.com/docs/en/sub-agents

- **Fresh context.** A subagent gets its own system prompt (the agent file body) "plus basic environment details like the working directory, not the Claude Code system prompt", and "starts without your conversation history". So every delegation prompt must carry the inputs it needs.
- **Preloaded skills.** With `skills:`, "the full content of each listed skill is injected into the subagent's context at startup, up to the first 32 distinct names". Subagents can still invoke other skills through the Skill tool.
- **`Agent(type, …)` allow-list.** The `Agent(agent_type)` syntax "applies only to an agent running as the main thread with `claude --agent`". In a subagent definition, the type list inside the parentheses is ignored. So our orchestrator's allow-list is enforced only when it runs as `claude --agent orchestrator`. When the main session uses it as a subagent, it is not.
- **Nesting and depth.** "By default, a subagent can spawn subagents of its own, up to three layers below the main conversation." Our experts set `disallowedTools: Agent`, so only the orchestrator delegates, and hand-offs flow back through it.
- **Foreground vs background.** Foreground subagents block until complete. Background subagents "run concurrently while you continue working". With nothing configured, subagents Claude spawns from the main conversation start in the background. Permission prompts from a background subagent surface in the main session, naming the subagent.
- **Running in parallel.** "For independent investigations, spawn multiple subagents to work simultaneously." We do this by making several Agent calls in one turn. Parallel tasks must not edit the same files; that is our rule, not the docs'.
- **Descriptions drive automatic delegation.** "Claude automatically delegates tasks based on the task description in your request, the `description` field…". To encourage it, include "use proactively". Keep descriptions short, and make each specific enough to route to one subagent. The combined set has a "15,000-token description budget", and going over it triggers a startup warning.
- **`maxTurns`** stops a subagent and returns its output marked as partial; Claude can resume it.
