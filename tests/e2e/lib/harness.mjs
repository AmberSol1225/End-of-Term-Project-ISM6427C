// A tiny sequential test runner (no @playwright/test): tests are registered by the spec files,
// run in order, and reported as commands-with-output style lines. A failing test never stops the run.
import { performance } from "node:perf_hooks";

export class Runner {
  constructor({ filter = null, timeoutMs = 60_000 } = {}) {
    this.filter = filter;
    this.timeoutMs = timeoutMs;
    this.tests = [];
    this.current = "";
  }
  /** `t` handed to each spec: t.test(name, fn). */
  api(specName) {
    return { test: (name, fn, opts = {}) => this.tests.push({ spec: specName, name, fn, timeoutMs: opts.timeoutMs ?? this.timeoutMs }) };
  }
  async run() {
    const results = [];
    let lastSpec = "";
    for (const t of this.tests) {
      if (this.filter && !`${t.spec} ${t.name}`.toLowerCase().includes(this.filter.toLowerCase())) continue;
      if (t.spec !== lastSpec) {
        console.log(`\n${t.spec}`);
        lastSpec = t.spec;
      }
      const t0 = performance.now();
      let timer;
      try {
        await Promise.race([
          t.fn(),
          new Promise((_, rej) => {
            timer = setTimeout(() => rej(new Error(`test timed out after ${t.timeoutMs} ms`)), t.timeoutMs);
          }),
        ]);
        const ms = Math.round(performance.now() - t0);
        console.log(`  ✓ ${t.name} (${ms} ms)`);
        results.push({ ...t, ok: true, ms });
      } catch (e) {
        const ms = Math.round(performance.now() - t0);
        const msg = String(e?.stack ?? e?.message ?? e).split("\n").slice(0, 6).join("\n        ");
        console.log(`  ✗ ${t.name} (${ms} ms)\n        ${msg}`);
        results.push({ ...t, ok: false, ms, error: msg });
      } finally {
        clearTimeout(timer);
      }
    }
    return results;
  }
}

export function assert(cond, message) {
  if (!cond) throw new Error(message);
}
export function equal(actual, expected, label = "value") {
  if (actual !== expected) throw new Error(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}
export function deepEqual(actual, expected, label = "value") {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) throw new Error(`${label}: expected ${b}, got ${a}`);
}
export function includes(haystack, needle, label = "text") {
  if (!String(haystack).includes(needle)) throw new Error(`${label}: expected to contain ${JSON.stringify(needle)}, got ${JSON.stringify(String(haystack).slice(0, 300))}`);
}
