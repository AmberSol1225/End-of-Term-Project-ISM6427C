// Lints ADRs against Nygard's format as this project applies it
// (docs/01-architecture-decision-records.md).
// Run: node 02-adr-lint.mjs [adr-dir]   (default: ./adr). Exit 1 on problems.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";

const SECTIONS = ["Context", "Decision", "Status", "Consequences"];
const STATUS_RE = /^(proposed|accepted|deprecated|superseded by (\d{4}))\b/i;
const MAX_WORDS = 900; // about two pages

export function lintAdr(fileName, text, allNumbers = new Set()) {
  const errs = [];
  const m = /^(\d{4})-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/.exec(fileName);
  if (!m) errs.push("file name must be NNNN-kebab-title.md");
  const num = m?.[1];
  const title = /^# (\d{4})\. (.+)$/m.exec(text);
  if (!title) errs.push('first heading must be "# NNNN. Short noun-phrase title"');
  else if (num && title[1] !== num) errs.push(`heading number ${title[1]} does not match file number ${num}`);
  const headings = [...text.matchAll(/^## (.+)$/gm)].map((h) => h[1].trim());
  for (const s of SECTIONS) if (!headings.includes(s)) errs.push(`missing "## ${s}"`);
  const body = (name) => (text.split(new RegExp(`^## ${name}\\s*$`, "m"))[1] || "").split(/^## /m)[0].trim();
  const status = body("Status");
  const sm = STATUS_RE.exec(status);
  if (headings.includes("Status") && !sm) errs.push(`status "${status.split("\n")[0]}" must start with proposed, accepted, deprecated or "superseded by NNNN"`);
  if (sm?.[2] && !allNumbers.has(sm[2])) errs.push(`superseded by ${sm[2]}, but no ADR ${sm[2]} exists`);
  const decision = body("Decision");
  if (headings.includes("Decision") && !/\bWe will\b/.test(decision)) errs.push('Decision should be stated in active voice: "We will …"');
  const consequences = body("Consequences");
  if (headings.includes("Consequences") && consequences.split(/[.!?](\s|$)/).filter((x) => x && x.trim()).length < 2) errs.push("Consequences should list more than one effect (good and bad)");
  const words = text.split(/\s+/).filter(Boolean).length;
  if (words > MAX_WORDS) errs.push(`${words} words; keep an ADR to one or two pages (≤ ${MAX_WORDS})`);
  if (/(sk-ant-|ghp_|github_pat_)[A-Za-z0-9_]{8,}/.test(text)) errs.push("looks like it contains a secret");
  return errs;
}

export function lintDir(dir) {
  const files = readdirSync(dir).filter((f) => f.endsWith(".md") && f !== "README.md").sort();   // README.md is the index, not an ADR
  const nums = files.map((f) => f.slice(0, 4));
  const all = new Set(nums);
  const out = {};
  for (const f of files) out[f] = lintAdr(f, readFileSync(join(dir, f), "utf8"), all);
  const dupes = nums.filter((n, i) => nums.indexOf(n) !== i);
  if (dupes.length) out["(numbering)"] = [`numbers reused: ${[...new Set(dupes)].join(", ")} (numbers are never reused)`];
  return out;
}

// Self-test with bad ADRs that each break one rule.
const good = readFileSync(new URL("./adr/0005-ingredient-recipes-endpoint.md", import.meta.url), "utf8");
assert.deepEqual(lintAdr("0005-ingredient-recipes-endpoint.md", good, new Set(["0005"])), []);
const bad = [
  ["0006-x.md", good.replace("# 0005.", "# 0006.").replace("## Consequences", "## Results"), /missing "## Consequences"/],
  ["0006-x.md", good.replace("# 0005.", "# 0006.").replace(/## Status\n[^\n]+/, "## Status\nmaybe later"), /must start with proposed/],
  ["0006-x.md", good.replace("# 0005.", "# 0006.").replace(/## Status\n[^\n]+/, "## Status\nsuperseded by 0042"), /no ADR 0042 exists/],
  ["0006-x.md", good.replace("# 0005.", "# 0006.").replace("We will add", "Adding"), /active voice/],
  ["0007-x.md", good, /does not match file number/],
  ["6-ingredients.md", good, /NNNN-kebab-title/],
  ["0006-x.md", good.replace("# 0005.", "# 0006.") + " word".repeat(900), /keep an ADR to one or two pages/],
];
for (const [file, text, want] of bad) {
  const errs = lintAdr(file, text, new Set(["0005", "0006", "0007"]));
  assert.ok(errs.some((e) => want.test(e)), `${want} not found in ${JSON.stringify(errs)}`);
  console.log(`caught: ${errs.find((e) => want.test(e))}`);
}

// Lint the real folder.
const dir = process.argv[2] || new URL("./adr", import.meta.url).pathname;
const results = lintDir(dir);
let problems = 0;
for (const [f, errs] of Object.entries(results)) {
  console.log(errs.length ? `FAIL ${f}` : `ok   ${f}`);
  for (const e of errs) console.log(`  - ${e}`), problems++;
}
if (problems) process.exit(1);
console.log("OK 02-adr-lint");
