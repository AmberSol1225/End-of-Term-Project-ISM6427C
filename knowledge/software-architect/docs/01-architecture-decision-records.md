# Architecture decision records (ADRs)

Sources (read 2026-12-14):
- Michael Nygard, *Documenting Architecture Decisions* (2011, CC0): https://cognitect.com/blog/2011/11/15/documenting-architecture-decisions
- ADR GitHub organisation: https://adr.github.io/

## Definitions (adr.github.io)
- An **architectural decision (AD)** is "a justified design choice that addresses a functional or non-functional requirement that is architecturally significant".
- An **ADR** "captures a single AD and its rationale". The collection of ADRs in a project is its **decision log**.

## Nygard's format (the one our skill uses)
- **When to write one:** for "architecturally significant" decisions, "those that affect the structure, non-functional characteristics, dependencies, interfaces, or construction techniques".
- **Title:** a short noun phrase, e.g. "ADR 9: LDAP for Multitenant Integration".
- **Context:** "the forces at play, including technological, political, social, and project local". It is value-neutral: "simply describing facts".
- **Decision:** "our response to these forces", stated "in full sentences, with active voice. 'We will …'"
- **Status:** "proposed" if stakeholders haven't agreed yet, "accepted" once agreed, or "deprecated"/"superseded" with a reference to the replacement.
- **Consequences:** "All consequences should be listed here, not just the 'positive' ones."
- **Length:** "one or two pages long", written "as if it is a conversation with a future developer". Use full sentences; bullets are only for visual style.
- **Numbering:** "numbered sequentially and monotonically. Numbers will not be reused."
- **Reversals:** "If a decision is reversed, we will keep the old one around, but mark it as superseded."
- **Why it matters:** without the rationale, a newcomer can only "blindly accept" or "blindly change" a decision.

## How this project applies it
- Location: `docs/adr/NNNN-kebab-title.md`, numbered with four digits. D1–D4 in `docs/README.md` are 0001–0004.
- Our headings: `Context`, `Decision`, `Status`, `Consequences`. Status is one of `proposed`, `accepted`, `deprecated` or `superseded by NNNN`.
- Write an ADR for a new dependency, a new function or Blobs store, an API contract change, or any change to a security boundary.
- Changes to D1–D4 are proposed **to the project lead**. An agent may draft the ADR, but only the lead accepts it.
- Lint ADRs with `examples/02-adr-lint.mjs`.
