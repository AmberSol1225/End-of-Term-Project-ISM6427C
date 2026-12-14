// Example 1: lint screen states and alert copy against Apple HIG rules (Loading, Alerts, Tab bars).
// Every screen must define loading/empty/error/offline (or say why not); alert titles must be
// specific; buttons 1-2 words, no OK/Yes/No in action alerts, a Cancel button, no default button
// on publish-to-production; error copy never leaks codes, URLs or stack traces.
// Run: node 01-copy-and-states-lint.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const STATES = ["loading", "empty", "error", "offline"];
const VAGUE_TITLES = /^(error|oops|something went wrong|are you sure\??|confirm|warning)\.?$/i;
const LEAKS = /\b(\d{3} |status|stack|exception|undefined|null|https?:\/\/|api[_-]?key|token)\b/i;

export function lint(spec) {
  const problems = [];
  for (const [name, s] of Object.entries(spec.screens)) {
    for (const st of STATES) {
      const v = s[st];
      if (!v) { problems.push(`${name}: missing ${st} state`); continue; }
      if (v.kind === "na") { if (!v.reason) problems.push(`${name}.${st}: "na" needs a reason`); continue; }
      const text = [v.title, v.message, v.text].filter(Boolean).join(" ");
      if (!text) problems.push(`${name}.${st}: no copy`);
      if (v.title && VAGUE_TITLES.test(v.title.trim())) problems.push(`${name}.${st}: vague title "${v.title}" (HIG Alerts: avoid "Error")`);
      if (LEAKS.test(text)) problems.push(`${name}.${st}: copy leaks technical detail: "${text}"`);
      if (st === "error" && !(v.actions ?? []).length) problems.push(`${name}.error: give a way forward (Retry or an alternative)`);
      for (const a of v.actions ?? []) if (a.split(/\s+/).length > 2) problems.push(`${name}.${st}: action "${a}" longer than 2 words`);
    }
  }
  for (const a of spec.alerts) {
    if (VAGUE_TITLES.test(a.title.trim())) problems.push(`alert ${a.id}: vague title`);
    if (a.title.split(/\s+/).length > 12) problems.push(`alert ${a.id}: title may wrap past two lines`);
    if (!a.buttons.includes("Cancel")) problems.push(`alert ${a.id}: needs a button titled exactly "Cancel"`);
    for (const b of a.buttons) {
      if (/^(ok|yes|no)$/i.test(b)) problems.push(`alert ${a.id}: button "${b}" - name the result instead (HIG Alerts)`);
      if (b.split(/\s+/).length > 2) problems.push(`alert ${a.id}: button "${b}" longer than 2 words`);
    }
    if (a.defaultButton === "Cancel") problems.push(`alert ${a.id}: Cancel must not be the default button`);
    if (a.id === "approve" && a.defaultButton) problems.push(`alert approve: no default button, so Return can't publish to production by reflex`);
    if (a.buttons.at(-1) === "Cancel" && a.buttons.length > 1) problems.push(`alert ${a.id}: Cancel goes on the leading side`);
  }
  return problems;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const spec = JSON.parse(readFileSync(new URL("screen-states.json", import.meta.url), "utf8"));
  assert.deepEqual(lint(spec), []);
  console.log(`screen-states.json: ${Object.keys(spec.screens).length} screens x 4 states and ${spec.alerts.length} alerts pass`);

  const bad = {
    screens: { list: { loading: { kind: "skeleton", text: "Loading" }, error: { kind: "inline", title: "Error", message: "Request failed with status 502 at https://api.example" } } },
    alerts: [{ id: "approve", title: "Are you sure?", buttons: ["OK", "Yes, publish it now"], defaultButton: "OK" }],
  };
  const got = lint(bad);
  for (const want of ["missing empty", "missing offline", "vague title \"Error\"", "leaks technical", "way forward", "alert approve: vague", "exactly \"Cancel\"", "button \"OK\"", "longer than 2 words", "no default button"]) {
    assert.ok(got.some((g) => g.includes(want)), `expected a problem containing ${want}\n${got.join("\n")}`);
  }
  console.log(`bad spec: ${got.length} problems caught`);
  console.log("OK 01-copy-and-states-lint");
}
