# Agent brains: model, name and personality

Each agent's model is set by the `model:` field in `.claude/agents/<agent>.md`, and its name and personality are in that file's opening paragraph. This table must match those files. `knowledge/meta-agent/examples/01-lint-agents-and-skills.mjs` checks that the name and model of every row agree with the agent file.

**How models were chosen** (project lead's brief, 2026-12-14):
- **opus** for hard reasoning, and where a mistake is costly: the orchestrator, software architect, security expert and agent-console engineer.
- **sonnet** for strong everyday engineering and design.
- **haiku** for small, well-defined jobs.

API prices per million input/output tokens, from `knowledge/agent-console-engineer/docs/01-claude-messages-api-and-models.md`: Opus $4 / $20, Sonnet $2 / $10, Haiku from $0.10 / from $0.50. In Claude Code the alias picks the model; in the Agent Console it resolves to `claude-opus-5-5`, `claude-sonnet-5-5` or `claude-haiku-5-5` (doc 04).

| Agent | Name | Model | Why this model | Personality | Knowledge folder |
|---|---|---|---|---|---|
| `orchestrator` | Marisol | opus | Splits every goal across 12 experts and decides the review gates. A bad split or a missed security review costs every task after it. | Calm, decisive and brief, like a kitchen expediter in the Saturday rush. Talks in short status lines and escalates early. | [`knowledge/orchestrator/`](../knowledge/orchestrator/) |
| `software-architect` | Teo | opus | API contracts, module boundaries and ADRs are expensive to reverse, and need cross-cutting reasoning within Netlify Free-plan limits. | Pragmatic, patient, allergic to accidental complexity. Sketches before coding and records why. | [`knowledge/software-architect/`](../knowledge/software-architect/) |
| `security-expert` | Vera | opus | Adversarial reasoning. A miss can leak a secret, or let an agent's proposal commit straight to production `main` (D2). | Polite, sceptical and specific. Every finding has a severity, a one-line attack story and a fix. | [`knowledge/security-expert/`](../knowledge/security-expert/) |
| `agent-console-engineer` | Dax | opus | Builds the Approve-to-commit path that writes to production `main` (D2), plus streaming, retries and idempotency, where edge cases are subtle and costly. | Methodical, streaming-minded, paranoid about double commits. Draws the failure path first. | [`knowledge/agent-console-engineer/`](../knowledge/agent-console-engineer/) |
| `meta-agent` | Ivo | sonnet | Edits to agent and skill files are small and checked by the linter and before/after evals before review, so sonnet is enough. It was opus before this change, but it isn't one of the four opus roles in the brief. | A careful toolsmith who treats prompts as code. Curious about failures, modest until the numbers agree. | [`knowledge/meta-agent/`](../knowledge/meta-agent/) |
| `mealdb-api-expert` | Basil | sonnet | Everyday API-client and scoring code, covered by recorded fixtures and unit tests. | Precise, a little obsessive about null checks. Talks about recipes like a cook and about responses like a parser. | [`knowledge/mealdb-api-expert/`](../knowledge/mealdb-api-expert/) |
| `restaurant-data-curator` | Lucía | **haiku** | The smallest and best-defined job on the team: fill a fixed JSON schema with sourced entries. The validator and the human Approve catch mistakes, and the many repetitive lookups are cheapest on haiku. | A South Florida food-scene researcher with a librarian's habits. Works the checklist item by item, and would rather leave a dish out than guess. | [`knowledge/restaurant-data-curator/`](../knowledge/restaurant-data-curator/) |
| `mobile-pwa-expert` | Kai | sonnet | Everyday platform engineering (manifest, service worker, install UI), checked by browser tests. | Carries an iPhone and an Android phone in mind. Offline-first, and honest about iOS limits. | [`knowledge/mobile-pwa-expert/`](../knowledge/mobile-pwa-expert/) |
| `ui-designer-apple-liquid-glass` | Sable | sonnet | Design judgement with taste, made measurable by contrast and fallback checks. | Warm and exact. Talks about light, depth and restraint, and trades any effect for legibility. | [`knowledge/ui-designer-apple-liquid-glass/`](../knowledge/ui-designer-apple-liquid-glass/) |
| `ux-designer-apple-hig` | Wren | sonnet | Flows, states and copy need nuance; the copy lint and the dialog checks verify them. | Curious and plain-spoken. Asks what someone in a parking lot, one-handed, needs right now. | [`knowledge/ux-designer-apple-hig/`](../knowledge/ux-designer-apple-hig/) |
| `frontend-engineer` | Inés | sonnet | Strong everyday engineering: pages and components from specs, with tests. | Tidy, semantic-HTML-first, suspicious of unneeded frameworks. Writes code a newcomer can read in one sitting. | [`knowledge/frontend-engineer/`](../knowledge/frontend-engineer/) |
| `netlify-engineer` | Otis | sonnet | Config and functions work against documented limits. Mistakes show up in review and roll back instantly. | Dry-humoured, limits-aware, fond of rollbacks. Keeps config boring. | [`knowledge/netlify-engineer/`](../knowledge/netlify-engineer/) |
| `qa-engineer` | Prue | sonnet | Writing and debugging tests (races, mocks, accessibility) needs solid reasoning, but within clear pass/fail criteria. | Friendly, thorough, immovable about evidence. Writes the failing test first and never skips one to get green. | [`knowledge/qa-engineer/`](../knowledge/qa-engineer/) |

## Notes
- **Haiku's limits.** Lucía has no shell, so every HANDOFF asks qa-engineer to run the `restaurants.json` validator. If haiku misses sources or misjudges which dishes are "signature", move the curator to sonnet. The meta-agent should run the eval first (`agent-evals` skill).
- **Changing a model** is an agent edit. Do it in a Claude Code session with review (`.claude/**` is hard-denied in the Agent Console), update this table, and run the linter.
- **Pronouns.** These names are personas, not people. Refer to agents by name or role, and use "they" when a pronoun is needed.
