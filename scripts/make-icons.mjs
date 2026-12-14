// Generates the app icons from our own SVG mark (a bowl with a palm-leaf accent).
// Run locally: node scripts/make-icons.mjs   (needs Playwright's Chromium)
// The PNGs are committed; the Netlify build does not run this script.
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import { mkdirSync, writeFileSync } from "node:fs";

const out = new URL("../public/icons/", import.meta.url);
mkdirSync(out, { recursive: true });

const TEAL = "#0b7a75";
// The mark is drawn on a 100x100 grid and scaled by `s` around the centre.
function mark(s) {
  return `<g transform="translate(50 50) scale(${s}) translate(-50 -50)">
    <path d="M50 46 C44 34 46 22 56 14 C62 26 60 38 50 46 Z" fill="#bfeee9"/>
    <path d="M50 46 C58 38 70 36 80 40 C74 50 62 52 50 46 Z" fill="#ffffff"/>
    <path d="M50 46 C42 38 30 36 20 40 C26 50 38 52 50 46 Z" fill="#ffffff"/>
    <path d="M18 56 H82 C82 74 68 84 50 84 C32 84 18 74 18 56 Z" fill="#ffffff"/>
    <rect x="14" y="52" width="72" height="6" rx="3" fill="#ffffff"/>
    <path d="M32 66 Q50 74 68 66" fill="none" stroke="${TEAL}" stroke-width="3" stroke-linecap="round" opacity="0.55"/>
  </g>`;
}
const svg = (s, rounded = false) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100%" height="100%">
  <rect width="100" height="100" ${rounded ? 'rx="22"' : ""} fill="${TEAL}"/>${mark(s)}</svg>`;

// Standard icons: mark fills ~76% of the canvas. Maskable: inside the central 60% (safe zone is 80%).
const jobs = [
  ["icon-192.png", 192, svg(0.86)],
  ["icon-512.png", 512, svg(0.86)],
  ["apple-touch-icon-180.png", 180, svg(0.86)], // iOS rounds the corners itself: full-bleed square
  ["maskable-512.png", 512, svg(0.62)],
  ["favicon-32.png", 32, svg(1.0, true)],
];
writeFileSync(new URL("favicon.svg", out), svg(1.0, true));

const browser = await chromium.launch();
for (const [name, size, markup] of jobs) {
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  await page.setContent(`<style>html,body{margin:0;background:transparent}</style>${markup}`);
  await page.screenshot({ path: new URL(name, out).pathname, omitBackground: true });
  await page.close();
  console.log("wrote", name, `${size}x${size}`);
}
await browser.close();
