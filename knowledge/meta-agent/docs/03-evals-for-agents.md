# Evaluating agents (Claude docs + Anthropic research post)

Sources (read 2026-12-14):
- Define success criteria and build evaluations: https://platform.claude.com/docs/en/test-and-evaluate/develop-tests
- How we built our multi-agent research system (evaluation section): https://www.anthropic.com/research/multi-agent-research-system

## Eval design principles (Claude docs)
1. "**Be task-specific:** Design evals that mirror your real-world task distribution. Don't forget to factor in edge cases!"
2. "**Automate when possible:** Structure questions to allow for automated grading (for example, multiple-choice, string match, code-graded, LLM-graded)."
3. "**Prioritize volume over quality:** More questions with slightly lower signal automated grading is better than fewer questions with high-quality human hand-graded evals."

## Grading methods, fastest first
- **Code-based grading** ("Fastest and most reliable, extremely scalable"): exact match `output == golden_answer` or string match `key_phrase in output`.
- **Human grading** ("Most flexible and high quality, but slow and expensive. Avoid if possible.").
- **LLM-based grading** ("Fast and flexible… Test to ensure reliability first, then scale."). Use "detailed, clear rubrics", be "empirical or specific" (only "correct"/"incorrect" or a 1–5 scale), and "encourage reasoning".

## From the research post
- "Start evaluating immediately with small samples… about 20 queries representing real usage patterns". Early effect sizes are large, so a few cases show them.
- For agents that change state, use "end-state evaluation": did it reach the correct final state, not did it follow a script.
- "Human evaluation catches what automation misses."

## How the meta-agent applies this
- Every agent gets a small eval file of about 10–20 cases. Each case has an input task, a recorded or live output, and **code-graded** checks first: the HANDOFF block is valid, required phrases appear, forbidden patterns (secrets, `innerHTML`, `skip(`) do not, and every changed file is inside the allowed paths.
- Compare before and after an agent or skill edit on the same cases, and keep the change only if the pass rate does not drop.
- Live model runs cost money, so they need the project lead's OK (CLAUDE.md). `examples/02-eval-runner.mjs` grades **recorded** outputs offline, at no cost.
