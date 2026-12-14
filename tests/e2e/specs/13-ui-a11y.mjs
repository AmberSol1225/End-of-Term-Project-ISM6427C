// Browser: axe (WCAG 2.0/2.1/2.2 A and AA tags) on every page. The must-pass pages allow no violation at all;
// every other page allows no serious or critical one (the rest are printed as warnings so they are not lost).
import { assert } from "../lib/harness.mjs";
import { PHONE, axe, open, settle } from "../lib/ui.mjs";

const MUST_PASS = new Set(["Restaurants", "Restaurant", "Recipe", "Saved", "Login", "Console chat"]);

export default function (t, ctx) {
  const pub = [
    ["Home", "/"],
    ["Restaurants", "/restaurants"],
    ["Restaurant", null],
    ["Recipe", "/recipe/52937"],
    ["Saved", "/saved"],
    ["Search", "/search?q=chicken"],
    ["How it works", "/how-it-works/"],
    ["Resources", "/resources/"],
    ["Guide", "/guide/"],
    ["Login", "/auth/login.html"],
    ["Register", "/auth/register.html"],
    ["Forgot password", "/auth/forgot.html"],
    ["Offline page", "/offline.html"],
  ];
  const check = async (name, page) => {
    await settle(page);
    await page.waitForTimeout(400);
    const { violations, summary } = await axe(page);
    const hard = violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    if (MUST_PASS.has(name)) assert(violations.length === 0, `${name}: axe violations: ${summary.join(" ;; ")}`);
    else {
      if (violations.length) console.log(`    WARN ${name}: ${summary.join(" ;; ")}`);
      assert(hard.length === 0, `${name}: serious/critical axe violations: ${summary.filter((x) => /^(serious|critical)/.test(x)).join(" ;; ")}`);
    }
  };

  for (const [name, path] of pub) {
    t.test(`axe: ${name}`, async () => {
      const s = await ctx.newPage(PHONE);
      try {
        let p = path;
        if (!p) {
          const data = await (await fetch(ctx.host.url + "/api/restaurants")).json();
          const first = (data.restaurants ?? data)[0];
          p = `/restaurants/${first.slug ?? first.id}`;
        }
        await open(s.page, p);
        await check(name, s.page);
      } finally { await s.close(); }
    });
  }

  const consolePages = [
    ["Console agents", "/console/"],
    ["Console chat", "/console/agents/orchestrator"],
    ["Console proposals", "/console/proposals"],
  ];
  for (const [name, path] of consolePages) {
    t.test(`axe: ${name}`, async () => {
      const session = await ctx.sessionFor("superAal2");
      const s = await ctx.newPage({ session, ...PHONE });
      try { await open(s.page, path); await s.page.waitForTimeout(800); await check(name, s.page); } finally { await s.close(); }
    });
  }

  t.test("axe: Console proposal review", async () => {
    const id = await ctx.seedProposal({ files: [{ path: "docs/a11y-note.md", before: null, after: "# a\n\nb\n", baseSha: null }], title: "A11y note" });
    const session = await ctx.sessionFor("superAal2");
    const s = await ctx.newPage({ session, ...PHONE });
    try { await open(s.page, `/console/proposals/${id}`); await s.page.waitForTimeout(800); await check("Console proposal review", s.page); } finally { await s.close(); }
  });

  t.test("axe: Console no-access screen", async () => {
    const session = await ctx.sessionFor("admin");
    const s = await ctx.newPage({ session, ...PHONE });
    try { await open(s.page, "/console/"); await s.page.waitForTimeout(800); await check("Console no-access", s.page); } finally { await s.close(); }
  });
}
