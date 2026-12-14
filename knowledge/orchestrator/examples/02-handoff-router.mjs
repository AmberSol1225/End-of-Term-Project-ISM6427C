// Parses HANDOFF blocks returned by experts, checks them against the format in
// .claude/skills/orchestration-and-handoffs/SKILL.md, and turns "Needs from others"
// into the orchestrator's next delegations. Experts can't start other agents,
// so every cross-expert request travels this way.
// Run: node 02-handoff-router.mjs
import { readFileSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";
import { AGENTS } from "./01-plan-check.mjs";

const FIELDS = ["Status", "Summary", "Changed files", "Verified by", "Needs from others", "Risks / open questions"];
const STATUSES = ["done", "blocked", "needs-review"];

export function parseHandoff(text) {
  const start = text.lastIndexOf("\nHANDOFF\n") >= 0 ? text.lastIndexOf("\nHANDOFF\n") + 1 : text.startsWith("HANDOFF\n") ? 0 : -1;
  if (start < 0) return { errs: ["no HANDOFF block (it must be the last thing in the reply)"] };
  const lines = text.slice(start).split("\n").slice(1).filter((l) => l.trim());
  const fields = {}, errs = [];
  for (const l of lines) {
    const m = /^([A-Za-z /]+):\s*(.*)$/.exec(l);
    if (m && FIELDS.includes(m[1].trim())) fields[m[1].trim()] = m[2].trim();
  }
  for (const f of FIELDS) if (!(f in fields) || fields[f] === "") errs.push(`missing "${f}:"`);
  if (fields.Status && !STATUSES.includes(fields.Status)) errs.push(`Status "${fields.Status}" must be one of ${STATUSES.join(", ")}`);
  if (fields.Status === "done" && /^not run/i.test(fields["Verified by"] || "")) errs.push('Status "done" needs real verification, not "not run"');
  if (fields["Verified by"] && !/^not run/i.test(fields["Verified by"]) && !(/->|\bpassed\b|\bfailed\b|\bexit \d/i.test(fields["Verified by"]) || /\bOK\b/.test(fields["Verified by"])))
    errs.push("Verified by: name the command and its result (ground truth), e.g. 'npm test -> 12 passed'");
  const needs = [];
  const raw = fields["Needs from others"] || "none";
  if (!/^none$/i.test(raw)) {
    for (const part of raw.split(/;\s*(?=[a-z0-9-]+:)/)) {
      const m = /^([a-z0-9-]+):\s*(.+)$/.exec(part.trim());
      if (!m) { errs.push(`Needs from others: "${part}" must be "<agent-name>: <request>"`); continue; }
      if (!AGENTS.has(m[1])) errs.push(`Needs from others: unknown agent "${m[1]}"`);
      needs.push({ to: m[1], request: m[2] });
    }
  }
  const changed = (fields["Changed files"] || "").split(/;\s*(?=[\w.\-/]+:)/).map((s) => s.split(":")[0].trim()).filter((p) => p && p !== "none");
  return { errs, status: fields.Status, summary: fields.Summary, changed, needs, risks: fields["Risks / open questions"] };
}

// Turn a batch of hand-offs into the next wave of delegation prompts.
export function route(handoffs) {
  const next = [], escalate = [];
  for (const [from, h] of handoffs) {
    if (h.errs.length) { next.push({ to: from, task: `Your HANDOFF was incomplete (${h.errs.join("; ")}). Return a corrected HANDOFF block.` }); continue; }
    for (const n of h.needs) next.push({ to: n.to, task: n.request, inputs: `HANDOFF from ${from}: ${h.summary}`, files: h.changed });
    if (h.status === "blocked" && h.needs.length === 0) escalate.push(`${from} is blocked with no named helper: ask the project lead`);
    if (/D[1-4]\b|credential|spend|delete data|force-push/i.test(h.risks || "")) escalate.push(`${from} raised a lead-only risk: ${h.risks}`);
  }
  return { next, escalate };
}

if (import.meta.url === `file://${process.argv[1]}`) {
// Self-test on broken hand-offs.
const broken = [
  ["no block", "All done, trust me.", /no HANDOFF block/],
  ["bad status", "x\nHANDOFF\nStatus: finished\nSummary: s\nChanged files: a: b\nVerified by: npm test -> 1 passed\nNeeds from others: none\nRisks / open questions: none", /must be one of/],
  ["done but not run", "x\nHANDOFF\nStatus: done\nSummary: s\nChanged files: a: b\nVerified by: not run\nNeeds from others: none\nRisks / open questions: none", /needs real verification/],
  ["vague verification", "x\nHANDOFF\nStatus: done\nSummary: s\nChanged files: a: b\nVerified by: looks good\nNeeds from others: none\nRisks / open questions: none", /ground truth/],
  ["unknown helper", "x\nHANDOFF\nStatus: blocked\nSummary: s\nChanged files: none\nVerified by: not run\nNeeds from others: devops-wizard: fix it\nRisks / open questions: none", /unknown agent/],
  ["missing field", "x\nHANDOFF\nStatus: done\nSummary: s\nVerified by: npm test -> 1 passed\nNeeds from others: none\nRisks / open questions: none", /missing "Changed files:"/],
];
for (const [label, text, want] of broken) {
  const { errs } = parseHandoff(text);
  assert.ok(errs.some((e) => want.test(e)), `${label}: ${JSON.stringify(errs)}`);
  console.log(`caught: ${label} -> ${errs.find((e) => want.test(e))}`);
}

// Route the three example hand-offs.
const dir = new URL("./handoffs/", import.meta.url);
const parsed = readdirSync(dir).sort().map((f) => [f.replace(/\.txt$/, "").split("-").slice(1).join("-").replace(/-blocked$/, ""), parseHandoff(readFileSync(new URL(f, dir), "utf8"))]);
for (const [from, h] of parsed) { assert.deepEqual(h.errs, [], `${from}: ${h.errs}`); console.log(`ok   ${from}: ${h.status}, ${h.changed.length} file(s), ${h.needs.length} request(s)`); }
const { next, escalate } = route(parsed);
for (const n of next) console.log(`next -> ${n.to}: ${n.request ?? n.task}`);
for (const e of escalate) console.log(`escalate: ${e}`);
assert.deepEqual(next.map((n) => n.to).sort(), ["qa-engineer", "security-expert", "ux-designer-apple-hig"]);
assert.equal(escalate.length, 0);
console.log("OK 02-handoff-router");
}
