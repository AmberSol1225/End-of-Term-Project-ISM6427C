# Delegating to subagents (Anthropic, "How we built our multi-agent research system")

Source (read 2026-12-14): https://www.anthropic.com/research/multi-agent-research-system

## Quoted lessons
- **Teach the orchestrator how to delegate.** "Each subagent needs an objective, an output format, guidance on the tools and sources to use, and clear task boundaries. Without detailed task descriptions, agents duplicate work, leave gaps, or fail to find necessary information." Short instructions such as "research the semiconductor shortage" led to subagents doing "the exact same searches as other agents".
- **Scale effort to complexity.** Simple fact-finding needs "1 agent with 3-10 tool calls", direct comparisons "2-4 subagents", and complex research "more than 10 subagents with clearly divided responsibilities". Overinvesting in simple queries "was a common failure mode".
- **Cost.** "Agents typically use about 4× more tokens than chat interactions, and multi-agent systems use about 15× more tokens than chats." They suit tasks valuable enough to pay for it. Domains "that require all agents to share the same context or involve many dependencies between agents are not a good fit".
- **Parallel.** The lead "spins up 3-5 subagents in parallel rather than serially", which cut research time "by up to 90%".
- **Synchronous bottleneck.** The lead waits for each set of subagents, so "the entire system can be blocked while waiting for a single subagent".
- **Avoid the "game of telephone".** Subagents store their work in external systems "then pass lightweight references back to the coordinator". In our case that is changed files and paths in the HANDOFF, not pasted file contents.
- **Evaluate end state.** For agents that change state, "evaluate whether it achieved the correct final state" rather than whether it followed a specific process. Start evals early with about 20 real cases; human testers still catch what automation misses.

## Our delegation prompt (from `.claude/skills/orchestration-and-handoffs/SKILL.md`)
`Task · Why · Inputs · You may change / Do not change · Done when · Return: HANDOFF`. It maps one-to-one onto the four things the article says a subagent needs:

| Article | Our field |
|---|---|
| objective | Task and Why |
| output format | Return: the HANDOFF block |
| tools and sources | Inputs (files, prior hand-offs, the knowledge folder to read) |
| clear task boundaries | You may change / Do not change, and Done when |

## Effort guide for this team
| Goal | Experts |
|---|---|
| A copy tweak or one-file fix | 1 expert, then qa-engineer verifies |
| A new screen | Sable and Wren in parallel (design, flow), then frontend-engineer, then qa-engineer and Wren review |
| A new `/api/*` route | software-architect ADR first, then netlify-engineer and the domain expert in parallel on disjoint files, then security-expert and qa-engineer |
| Anything touching D1–D4, money or credentials | Stop and ask the project lead |
