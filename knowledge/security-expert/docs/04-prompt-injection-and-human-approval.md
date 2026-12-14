# Prompt injection, agents and human approval

Source (read 2026-12-14): OWASP LLM Prompt Injection Prevention Cheat Sheet, https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html (links to the AI Agent Security Cheat Sheet).

## Threats that apply to the Console
- Direct and **indirect** injection (instructions hidden in files an agent reads, e.g. a doc or `restaurants.json` entry).
- Agent-specific: "Thought/Observation Injection", "Tool Manipulation: Tricking agents into calling tools with attacker-controlled parameters", "Context Poisoning".
- System prompt extraction and data exfiltration (e.g. via markdown image links).
- Encoded/invisible text: "Unicode tag characters (U+E0000 to U+E007F) can carry hidden instructions".

## Controls OWASP lists, and how we apply them
| OWASP | Our control |
|---|---|
| "Require human approval for consequential tool actions before execution ... The execution component must verify approval for the exact action." | Approve button commits **exactly** the stored proposal (id + content hash); approve re-runs every guardrail. |
| "Reserve approval prompts for consequential actions" (approval fatigue) | Only commits need approval; reads and chat do not. |
| "Validate tool calls against user permissions ... tool-specific parameter validation ... least privilege" | `pathPolicy` allow-list, hard-deny list, size limits, secret scan, fine-grained token with Contents only. |
| "A control that runs only in the browser is advisory" (CWE-602) | All checks run in functions; the UI only mirrors them. |
| "Conversation history received from the client is untrusted input" | Jobs keep the transcript server-side in Blobs; the browser sends only a job id + new message. Never accept client-sent `assistant`/`system` turns. |
| "Re-check authorization for every action at execution time" | Approve checks the session, Origin, daily cap and `baseSha` at the moment of commit. |
| Rate limiting and logging "excluding credentials, secrets, and unnecessary sensitive prompt or response content" | `config.rateLimit`, token budget, logs hold ids and decisions only. |
