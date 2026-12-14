// Example 1: WCAG 2.2 contrast check for Sable's tokens, light and dark.
// Formula from https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html (definitions):
//   L = 0.2126R + 0.7152G + 0.0722B, channel c<=0.04045 ? c/12.92 : ((c+0.055)/1.055)^2.4
//   ratio = (L1 + 0.05) / (L2 + 0.05), never rounded before comparing.
// Glass: a translucent colour is composited over each test backdrop (white, black, a bright food
// orange). Blur does not change a flat backdrop; the saturate() filter is ignored (approximation).
// Run: node 01-contrast-check.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const here = new URL(".", import.meta.url);
export function parseColor(s) {
  s = s.trim();
  let m = s.match(/^#([0-9a-f]{6})$/i);
  if (m) return { r: parseInt(m[1].slice(0, 2), 16), g: parseInt(m[1].slice(2, 4), 16), b: parseInt(m[1].slice(4, 6), 16), a: 1 };
  m = s.match(/^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*(?:\/\s*([\d.]+))?\s*\)$/);
  if (m) return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] };
  throw new Error(`unsupported colour ${s}`);
}
const lin = (c8) => { const c = c8 / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
export const luminance = ({ r, g, b }) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
export function ratio(a, b) { const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (l1 + 0.05) / (l2 + 0.05); }
export const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });

export function readTokens(css) {
  const block = (re) => Object.fromEntries([...(css.match(re)?.[1] ?? "").matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].replace(/\/\*.*?\*\//g, "").trim()]));
  const light = block(/^:root\s*\{([\s\S]*?)\n\}/m);
  const dark = { ...light, ...block(/prefers-color-scheme:\s*dark\)\s*\{\s*:root\s*\{([\s\S]*?)\}/) };
  return { light, dark };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  // Formula sanity checks against well-known values.
  assert.equal(ratio(parseColor("#000000"), parseColor("#ffffff")), 21);
  assert.ok(ratio(parseColor("#767676"), parseColor("#ffffff")) >= 4.5, "#767676 on white is the classic 4.54:1");
  assert.ok(ratio(parseColor("#777777"), parseColor("#ffffff")) < 4.5, "#777777 on white fails (4.48:1) - no rounding up");

  const { light, dark } = readTokens(readFileSync(new URL("tokens.css", here), "utf8"));
  const { pairs } = JSON.parse(readFileSync(new URL("contrast-pairs.json", here), "utf8"));
  let failures = 0;
  for (const [mode, t] of [["light", light], ["dark", dark]]) {
    for (const p of pairs) {
      const fg = parseColor(t[p.fg]); const bgRaw = parseColor(t[p.bg]);
      const backdrops = p.glassOver ? p.glassOver.map(parseColor) : [parseColor(t["--bg"])];
      const worst = Math.min(...backdrops.map((bd) => ratio(over(fg, bd), over(bgRaw, bd))));
      const ok = worst >= p.min;
      if (!ok) failures++;
      console.log(`${ok ? "pass" : "FAIL"} ${mode.padEnd(5)} ${worst.toFixed(2).padStart(5)}:1 (min ${p.min}) ${p.use}`);
    }
  }
  assert.equal(failures, 0, `${failures} pair(s) below WCAG AA`);
  console.log("OK 01-contrast-check");
}
