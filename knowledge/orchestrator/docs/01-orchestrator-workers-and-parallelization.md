# Orchestrator-workers and parallelization (Anthropic, "Building effective agents")

Source (read 2026-12-14): https://www.anthropic.com/research/building-effective-agents (the old /engineering/ URL redirects here)

## The patterns we use
- **Parallelization, sectioning:** "Breaking a task into independent subtasks run in parallel." Use it "when the divided subtasks can be parallelized for speed", and because "LLMs generally perform better when each consideration is handled by a separate LLM call."
- **Parallelization, voting:** "Running the same task multiple times to get diverse outputs." The docs give security review as an example: "several different prompts review and flag the code if they find a problem."
- **Orchestrator-workers:** "a central LLM dynamically breaks down tasks, delegates them to worker LLMs, and synthesizes their results." It is "well-suited for complex tasks where you can't predict the subtasks needed (in coding, for example, the number of files that need to be changed…)". The key difference from parallelization is that "subtasks aren't pre-defined, but determined by the orchestrator."
- **Evaluator-optimizer:** one call generates and another evaluates in a loop. It fits "when we have clear evaluation criteria". This is our review gates: security-expert, qa-engineer, Wren.

## Principles quoted
- "Find the simplest solution possible, and only increase complexity when needed." Agentic systems "trade latency and cost for better task performance".
- Agents need "ground truth" from the environment at each step (tool results, code execution), and "stopping conditions (such as a maximum number of iterations)".
- Three core principles: **simplicity**, **transparency** ("explicitly showing the agent's planning steps"), and careful tool **documentation and testing**.

## How this team applies it
- Don't delegate a one-file fix. Do it yourself or give it to one expert. Fan out only when there are independent parts.
- Show the plan (tasks, owners, waves) to the human before a large fan-out. That is the transparency principle.
- Ground truth means each HANDOFF's `Verified by:` lists commands and their results. "Looks right" is not verification.
- Stopping condition: if an expert comes back `blocked` twice on the same thing, escalate to the project lead instead of looping.
