# Prompting practices that apply to agent and skill files

Source (read 2026-12-14): https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices

| Practice (quoted) | How it shows up in our agent files |
|---|---|
| "Be clear and direct… Think of Claude as a brilliant but new employee who lacks context on your norms and workflows." Key test: show the prompt to a colleague with minimal context. | Each agent file says the job, the files it owns and what "done" means. A new teammate could follow it. |
| "Providing context or motivation behind your instructions… can give Claude more information about your goals." | State the reason behind each rule, e.g. "Approve commits straight to main (D2), so…". |
| "Examples are one of the most reliable ways to steer Claude's output format… make them relevant, diverse, structured." | `knowledge/<agent>/examples/` holds 2–3 worked examples per agent, all run and verified. |
| "Structure prompts with XML tags" when mixing instructions, context, examples and inputs. | Agent Console prompts wrap untrusted input (proposal text, fetched pages) in tags and say it is data. |
| "Give Claude a role… Even a single sentence makes a difference." | Every agent body opens with a one-line persona. |
| **Subagent orchestration:** the latest models "delegate to subagents more readily"; "watch for overuse". The docs' sample guidance: "For simple tasks, sequential operations, single-file edits… work directly rather than delegating." | The orchestrator's effort guide (its knowledge `docs/02`) says when not to fan out. |
| **Overeagerness:** some models "overengineer by creating extra files, adding unnecessary abstractions". The fix: "Only make changes that are directly requested or clearly necessary." | Each expert has "You may change / Do not change" boundaries. |
| **Avoid focusing on passing tests:** "Tests are there to verify correctness, not to define the solution… If… any of the tests are incorrect, please inform me rather than working around them." | Matches CLAUDE.md: "Never skip a test to get green." |
| **Minimizing hallucinations:** "Never speculate about code you have not opened." | The new "Before you answer" section: read `knowledge/<agent>/` and the files involved before answering, and prefer them over memory. |

Note: the page says a technique that names a model was "measured on that model". Test it against your own evals before you rely on it for another model.
