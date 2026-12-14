// Example 2: render the glass tab bar in Chromium and prove every fallback switches on.
// Checks: blur by default; opaque under prefers-reduced-transparency, prefers-contrast: more and
// forced-colors; tabs >= 44x44 CSS px; last card not hidden behind the bar when scrolled to the end.
// Run: node 02-glass-fallbacks.mjs   (uses the preinstalled Playwright; no network)
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const { chromium, devices } = createRequire(import.meta.url)("playwright");

const url = "file://" + fileURLToPath(new URL("demo.html", import.meta.url));
const browser = await chromium.launch();
const context = await browser.newContext(devices["iPhone 13"]);
const page = await context.newPage();
await page.goto(url);
const glass = () => page.$eval(".tabbar", (el) => { const s = getComputedStyle(el); return { bf: s.backdropFilter, bg: s.backgroundColor }; });
const isOpaque = (bg) => /^rgb\(/.test(bg) || /, 1\)$/.test(bg);

let g = await glass();
assert.match(g.bf, /blur\(20px\)/); assert.ok(!isOpaque(g.bg), `glass should be translucent, got ${g.bg}`);
console.log(`default:                 backdrop-filter=${g.bf}, background=${g.bg}`);

const cdp = await context.newCDPSession(page);
await cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-transparency", value: "reduce" }] });
g = await glass(); assert.equal(g.bf, "none"); assert.ok(isOpaque(g.bg), g.bg);
console.log(`reduced transparency:    backdrop-filter=${g.bf}, background=${g.bg}`);
await cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-contrast", value: "more" }] });
g = await glass(); assert.equal(g.bf, "none"); assert.ok(isOpaque(g.bg), g.bg);
const border = await page.$eval(".tabbar", (el) => getComputedStyle(el).borderTopWidth);
assert.equal(border, "2px");
console.log(`more contrast:           backdrop-filter=${g.bf}, border=${border}`);
await cdp.send("Emulation.setEmulatedMedia", { features: [] });

await page.emulateMedia({ forcedColors: "active" });
g = await glass(); assert.equal(g.bf, "none");
console.log(`forced colors:           backdrop-filter=${g.bf}`);
await page.emulateMedia({ forcedColors: "none", colorScheme: "dark" });
g = await glass(); assert.match(g.bf, /blur/);
console.log(`dark:                    background=${g.bg}`);

const sizes = await page.$$eval(".tab", (els) => els.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
assert.ok(sizes.every(([w, h]) => w >= 44 && h >= 44), JSON.stringify(sizes));
console.log(`tab sizes (CSS px):      ${JSON.stringify(sizes)}`);

await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
const { lastBottom, barTop } = await page.evaluate(() => ({
  lastBottom: document.getElementById("last").getBoundingClientRect().bottom,
  barTop: document.querySelector(".tabbar").getBoundingClientRect().top }));
assert.ok(lastBottom <= barTop, `last card (${lastBottom}) hidden under bar (${barTop})`);
console.log(`scrolled to end:         last card bottom ${Math.round(lastBottom)} <= bar top ${Math.round(barTop)}`);

await browser.close();
console.log("OK 02-glass-fallbacks");
