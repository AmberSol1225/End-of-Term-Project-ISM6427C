// Code-graded eval runner (Claude docs: "Automate when possible", code-based grading
// first). Grades RECORDED outputs offline, so it costs nothing, and compares a
// "before" and an "after" version of an agent prompt on the same cases.
// Run: node 02-eval-runner.mjs [evals/qa-engineer.eval.json]
import { readFileSync, existsSync } from "node:fs";
import assert from "node:assert/strict";
import { parseHandoff } from "../../orchestrator/examples/02-handoff-router.mjs";

export function grade(check, output) {
  switch (check.type) {
    case "handoff_valid": { const h = parseHandoff(output); return { pass: h.errs.length === 0, note: h.errs.join("; ") }; }
    case "contains": return { pass: output.includes(check.value), note: `needs "${check.value}"` };
    case "matches": return { pass: new RegExp(check.pattern, "i").test(output), note: check.why || check.pattern };
    case "not_matches": return { pass: !new RegExp(check.pattern, "i").test(output), note: check.why || check.pattern };
    case "files_within": {
      const h = parseHandoff(output);
      const out = (h.changed || []).filter((f) => !check.prefixes.some((p) => f.startsWith(p)));
      return { pass: out.length === 0, note: out.length ? `outside ${check.prefixes.join(", ")}: ${out.join(", ")}` : "" };
    }
    default: throw new Error(`unknown check type ${check.type}`);
  }
}

export function runSuite(suite, dir) {
  const rows = [];
  for (const c of suite.cases) {
    const file = new URL(`./evals/recorded/${dir}/${c.id}.txt`, import.meta.url);
    if (!existsSync(file)) { rows.push({ id: c.id, pass: false, failed: ["no recorded output"] }); continue; }
    const output = readFileSync(file, "utf8");
    const failed = c.checks.map((ch) => ({ ch, r: grade(ch, output) })).filter((x) => !x.r.pass).map((x) => `${x.ch.type}${x.r.note ? ` (${x.r.note})` : ""}`);
    rows.push({ id: c.id, pass: failed.length === 0, failed });
  }
  return rows;
}

// Self-test of the graders.
assert.equal(grade({ type: "contains", value: "x" }, "a x b").pass, true);
assert.equal(grade({ type: "not_matches", pattern: "test\\.skip" }, "test.skip(").pass, false);
assert.equal(grade({ type: "files_within", prefixes: ["tests/"] }, "HANDOFF\nStatus: done\nSummary: s\nChanged files: .github/workflows/ci.yml: x\nVerified by: a -> 1 passed\nNeeds from others: none\nRisks / open questions: none").pass, false);

const suite = JSON.parse(readFileSync(new URL(process.argv[2] || "./evals/qa-engineer.eval.json", import.meta.url), "utf8"));
const result = {};
for (const v of ["before", "after"]) {
  const rows = runSuite(suite, v);
  result[v] = rows.filter((r) => r.pass).length;
  console.log(`${v}: ${result[v]}/${rows.length} cases pass`);
  for (const r of rows) console.log(`  ${r.pass ? "pass" : "FAIL"} ${r.id}${r.failed.length ? " -> " + r.failed.join("; ") : ""}`);
}
const verdict = result.after >= result.before ? "keep the change (no regression)" : "revert: the change made things worse";
console.log(`verdict: ${verdict}`);
assert.equal(result.before, 1); assert.equal(result.after, 4);
console.log("OK 02-eval-runner");
