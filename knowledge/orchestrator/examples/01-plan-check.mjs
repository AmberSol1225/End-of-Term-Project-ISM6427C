// Checks an orchestrator plan and prints the parallel "waves" to run.
// Rules (from .claude/skills/orchestration-and-handoffs/SKILL.md and CLAUDE.md):
// - every owner is a real agent in .claude/agents/ (and not the orchestrator itself)
// - dependsOn points at real tasks and has no cycles
// - tasks in the same wave never share a file (parallel tasks get disjoint files)
// - review gates: security-expert reviews any change under netlify/, and qa-engineer
//   comes after every task that changes code
// Run: node 01-plan-check.mjs [plan.json]
import { readFileSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";

const agentsDir = new URL("../../../.claude/agents/", import.meta.url);
export const AGENTS = new Set(readdirSync(agentsDir).filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -3)));

export function checkPlan(plan) {
  const errs = [];
  const byId = new Map(plan.tasks.map((t) => [t.id, t]));
  if (byId.size !== plan.tasks.length) errs.push("task ids must be unique");
  for (const t of plan.tasks) {
    if (!AGENTS.has(t.owner)) errs.push(`${t.id}: unknown owner "${t.owner}"`);
    if (t.owner === "orchestrator") errs.push(`${t.id}: the orchestrator delegates; it does not own tasks`);
    for (const d of t.dependsOn) if (!byId.has(d)) errs.push(`${t.id}: depends on missing task "${d}"`);
    if (!t.doneWhen) errs.push(`${t.id}: needs acceptance criteria (doneWhen)`);
  }
  if (errs.length) return { errs, waves: [] };

  // Kahn's algorithm, level by level = waves that can run in parallel.
  const waves = [], done = new Set();
  let left = [...plan.tasks];
  while (left.length) {
    const ready = left.filter((t) => t.dependsOn.every((d) => done.has(d)));
    if (!ready.length) { errs.push(`dependency cycle among: ${left.map((t) => t.id).join(", ")}`); break; }
    waves.push(ready);
    ready.forEach((t) => done.add(t.id));
    left = left.filter((t) => !done.has(t.id));
  }
  // Disjoint files inside a wave.
  for (const [i, wave] of waves.entries()) {
    const owner = new Map();
    for (const t of wave) for (const f of t.mayChange) {
      if (owner.has(f)) errs.push(`wave ${i + 1}: "${f}" is changed by both ${owner.get(f)} and ${t.id}; run them in sequence`);
      else owner.set(f, t.id);
    }
  }
  // Review gates.
  const ancestorsOf = (id, acc = new Set()) => { for (const d of byId.get(id).dependsOn) if (!acc.has(d)) { acc.add(d); ancestorsOf(d, acc); } return acc; };
  const touchesNetlify = plan.tasks.filter((t) => t.mayChange.some((f) => f.startsWith("netlify/")));
  const sec = plan.tasks.filter((t) => t.owner === "security-expert");
  for (const t of touchesNetlify) if (!sec.some((s) => ancestorsOf(s.id).has(t.id))) errs.push(`${t.id}: changes netlify/ but no security-expert task reviews it`);
  const codeTasks = plan.tasks.filter((t) => t.mayChange.some((f) => /^(public|netlify)\//.test(f)));
  const qa = plan.tasks.filter((t) => t.owner === "qa-engineer");
  for (const t of codeTasks) if (!qa.some((q) => ancestorsOf(q.id).has(t.id))) errs.push(`${t.id}: changes code but no qa-engineer task verifies it afterwards`);
  return { errs, waves };
}

if (import.meta.url === `file://${process.argv[1]}`) {
// Self-test: each bad plan breaks one rule.
const plan = JSON.parse(readFileSync(new URL(process.argv[2] || "./plan-fridge-feature.json", import.meta.url), "utf8"));
const mutate = (fn) => { const p = structuredClone(plan); fn(p); return checkPlan(p).errs; };
const find = (id, p) => p.tasks.find((t) => t.id === id);
const bad = [
  ["same file in one wave", (p) => find("design", p).mayChange.push("docs/ux/fridge.md"), /changed by both/],
  ["cycle", (p) => find("adr", p).dependsOn.push("qa"), /dependency cycle/],
  ["unknown owner", (p) => (find("fn", p).owner = "devops-wizard"), /unknown owner/],
  ["no security review", (p) => (p.tasks = p.tasks.filter((t) => t.id !== "sec").map((t) => ({ ...t, dependsOn: t.dependsOn.filter((d) => d !== "sec") }))), /no security-expert task reviews it/],
  ["qa runs too early", (p) => (find("qa", p).dependsOn = ["sec"]), /no qa-engineer task verifies it afterwards/],
  ["orchestrator owning work", (p) => (find("flow", p).owner = "orchestrator"), /delegates; it does not own/],
];
for (const [label, fn, want] of bad) {
  const errs = mutate(fn);
  assert.ok(errs.some((e) => want.test(e)), `${label}: ${JSON.stringify(errs)}`);
  console.log(`caught: ${label} -> ${errs.find((e) => want.test(e))}`);
}

const { errs, waves } = checkPlan(plan);
for (const e of errs) console.log(`PROBLEM ${e}`);
if (errs.length) process.exit(1);
waves.forEach((w, i) => console.log(`wave ${i + 1} (${w.length} in parallel): ${w.map((t) => `${t.id}=${t.owner}`).join(", ")}`));
console.log("OK 01-plan-check");
}
