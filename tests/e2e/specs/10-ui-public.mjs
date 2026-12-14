// Browser: the public app on a phone (390x844) and a desktop (1280x800), driven against the real functions
// and the fake TheMealDB. Expected copy and structure: docs/ux/flows-and-copy.md (Wren) and docs/api-contracts.md.
// A page that is missing or different fails here with a message that names what was expected.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { assert, equal, includes } from "../lib/harness.mjs";
import { DESKTOP, FORBIDDEN_CLAIMS, IOS_SAFARI_UA, PHONE, bodyText, gone, noHorizontalScroll, open, see, settle } from "../lib/ui.mjs";

export default function (t, ctx) {
  const data = JSON.parse(readFileSync(join(ctx.root, "data/restaurants.json"), "utf8"));
  const view = (opts) => ctx.newPage({ ...opts });
  const jerkMeal = JSON.parse(readFileSync(join(ctx.root, "tests/fixtures/mealdb/lookup-52937.json"), "utf8")).meals[0];

  for (const [label, opts] of [["phone 390x844", PHONE], ["desktop 1280x800", DESKTOP]]) {
    t.test(`home (${label}): h1, Today's pick, 'Next few days' with 5 cards, restaurants, TheMealDB credit, no sideways scroll`, async () => {
      const s = await view(opts);
      try {
        const { page } = s;
        await open(page, "/");
        await see(page.getByRole("heading", { level: 1, name: "Cook a South Florida favorite" }), "h1 'Cook a South Florida favorite'");
        await see(page.getByRole("heading", { level: 2, name: "Today's pick" }), "h2 \"Today's pick\"");
        await see(page.getByText(/^Today's pick ·/), "hero eyebrow \"Today's pick · <date>\"");
        await see(page.getByRole("link", { name: /^Cook this/ }), "'Cook this' link");
        await see(page.locator("summary", { hasText: "Why this one" }), "'Why this one' disclosure");
        const days = page.locator("section", { has: page.getByRole("heading", { level: 2, name: "Next few days" }) }).getByRole("listitem");
        await days.first().waitFor({ state: "visible", timeout: 8000 });
        equal(await days.count(), 5, "cards under 'Next few days'");
        await see(page.getByRole("heading", { level: 2, name: "Pick a South Florida restaurant" }), "restaurant section");
        await see(page.getByRole("button", { name: "Save all 5 for offline" }), "'Save all 5 for offline'");
        await see(page.getByRole("contentinfo").getByRole("link", { name: /TheMealDB/ }), "TheMealDB credit link in the footer");
        await noHorizontalScroll(page, label);
        // layout differs by width: bottom tab bar on a phone, header nav on desktop
        const tabBar = page.locator(".tab-bar");
        const headerNav = page.locator(".site-nav");
        if (opts === PHONE) {
          assert(await tabBar.isVisible(), "phone shows the bottom tab bar");
          assert(!(await headerNav.isVisible()), "phone hides the desktop header nav");
        } else {
          assert(!(await tabBar.isVisible()), "desktop hides the bottom tab bar");
          assert(await headerNav.isVisible(), "desktop shows the header nav");
        }
        const text = await bodyText(page);
        assert(!FORBIDDEN_CLAIMS.test(text), `forbidden claim in the copy: ${FORBIDDEN_CLAIMS.exec(text)?.[0]}`);
        equal(s.external.length, 0, `third-party requests: ${s.external.join(", ")}`);
        equal(s.errors.length, 0, `page errors: ${s.errors.join(" | ")}`);
      } finally {
        await s.close();
      }
    });
  }

  t.test("touch targets: every link and button on Home is at least 24x24 CSS px (WCAG 2.5.8); primary actions at least 44px tall on a phone", async () => {
    const s = await view(PHONE);
    try {
      await open(s.page, "/");
      await see(s.page.getByRole("heading", { level: 2, name: "Today's pick" }), "Today's pick");
      await settle(s.page);
      const small = await s.page.evaluate(() =>
        [...document.querySelectorAll("a[href], button, input, select, textarea")]
          .filter((el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && !el.closest("[hidden]") && !el.closest(".visually-hidden") && !el.classList.contains("skip-link") && !el.closest(".skip-link"); })
          .filter((el) => { const r = el.getBoundingClientRect(); const inline = el.tagName === "A" && getComputedStyle(el).display === "inline" && el.closest("p, li"); return !inline && (r.width < 24 || r.height < 24); })
          .map((el) => `${el.tagName.toLowerCase()} "${(el.innerText || el.getAttribute("aria-label") || "").trim().slice(0, 30)}" ${Math.round(el.getBoundingClientRect().width)}x${Math.round(el.getBoundingClientRect().height)}`),
      );
      equal(small.join("; "), "", "targets under 24x24");
      const cook = await s.page.getByRole("link", { name: /^Cook this/ }).first().boundingBox();
      assert(cook && cook.height >= 44, `'Cook this' is at least 44px tall (got ${cook?.height})`);
    } finally {
      await s.close();
    }
  });

  t.test("restaurants list shows every curated restaurant; opening one shows its ranked dishes with 'Signature dish #n'", async () => {
    const s = await view(PHONE);
    try {
      const { page } = s;
      await open(page, "/restaurants");
      await see(page.getByRole("heading", { level: 1, name: /Restaurants/ }), "h1 Restaurants");
      for (const r of data.restaurants) await see(page.getByRole("link", { name: new RegExp(r.name.replace(/[()]/g, "\\$&")) }), `restaurant card: ${r.name}`);
      const jerk = data.restaurants.find((r) => r.slug === "jerk-machine-lauderhill");
      await page.getByRole("link", { name: new RegExp(jerk.name) }).first().click();
      await see(page.getByRole("heading", { level: 1, name: new RegExp(jerk.name) }), `h1 ${jerk.name}`);
      await see(page.getByText(/Signature dish #1/), "'Signature dish #1'");
      await see(page.getByText(/Signature dish #2/), "'Signature dish #2'");
      await see(page.getByText("Jerk Chicken").first(), "dish name Jerk Chicken");
      await noHorizontalScroll(page, "restaurant page");
      equal(s.external.length, 0, `third-party requests: ${s.external.join(", ")}`);
    } finally {
      await s.close();
    }
  });

  t.test("a dish with no close recipe says 'No home recipe yet' and never links to a wrong recipe", async () => {
    const s = await view(PHONE);
    try {
      await open(s.page, "/restaurants/versailles-restaurant-miami");
      await see(s.page.getByText(/No home recipe yet/).first(), "'No home recipe yet'");
      const links = await s.page.locator('a[href^="/recipe/"]').count();
      equal(links, 0, "no recipe links for a restaurant whose dishes have idMeal null");
    } finally {
      await s.close();
    }
  });

  t.test("restaurant -> recipe: TheMealDB credit link, linked meal name, paired ingredients with checkboxes, steps, 'Save for offline', allergy disclosure", async () => {
    const s = await view(PHONE);
    try {
      const { page } = s;
      await open(page, "/restaurants/jerk-machine-lauderhill");
      await see(page.getByText(/Signature dish #1/), "dish list");
      await page.locator('a[href^="/recipe/52937"]').first().click();
      await see(page.getByRole("heading", { level: 1 }), "recipe h1");
      includes(await page.getByRole("heading", { level: 1 }).first().innerText(), jerkMeal.strMeal, "h1 is the TheMealDB meal name");
      const credit = page.getByRole("link", { name: /^TheMealDB/ }).first();
      await see(credit, "TheMealDB credit link");
      assert((await credit.getAttribute("href")).startsWith("https://www.themealdb.com/"), "credit links to themealdb.com");
      includes(await bodyText(page), "Recipe data and imagery: TheMealDB", "full credit sentence");
      await see(page.getByRole("button", { name: /Save for offline/ }), "'Save for offline' button");
      const boxes = page.getByRole("checkbox");
      await boxes.first().waitFor({ state: "visible" });
      assert((await boxes.count()) >= 10, `ingredient checkboxes (got ${await boxes.count()})`);
      const allergy = page.locator("summary", { hasText: "Allergies and diets" });
      await see(allergy, "allergy disclosure");
      await allergy.click();
      await see(page.getByText("TheMealDB isn't checked for allergies or diets. Read every ingredient before you cook."), "allergy copy");
      assert((await page.locator("ol li").count()) > 0, "numbered steps");
      equal(await page.locator("html").getAttribute("lang"), "en", "html lang");
      const text = await bodyText(page);
      assert(!FORBIDDEN_CLAIMS.test(text), `forbidden claim: ${FORBIDDEN_CLAIMS.exec(text)?.[0]}`);
      equal(s.external.length, 0, `third-party requests: ${s.external.join(", ")}`);
      equal(s.errors.length, 0, `page errors: ${s.errors.join(" | ")}`);
    } finally {
      await s.close();
    }
  });

  t.test("recipe states: meals:null -> \"We can't find that recipe\"; TheMealDB down -> \"TheMealDB isn't responding\" + Try again; never a made-up recipe", async () => {
    const s = await view(PHONE);
    try {
      const { page } = s;
      await open(page, "/recipe/99999999");
      await see(page.getByText("We can't find that recipe"), "not-found state");
      await see(page.getByRole("link", { name: "Open Saved" }), "Open Saved action");
      await open(page, "/recipe/500500");
      await see(page.getByText("TheMealDB isn't responding"), "error state");
      await see(page.getByRole("button", { name: "Try again" }), "Try again");
      assert((await page.getByRole("checkbox").count()) === 0, "no ingredient list on an error");
    } finally {
      await s.close();
    }
  });

  t.test("XSS: a hostile meal name is shown as text; no element or handler is injected", async () => {
    const s = await view(PHONE);
    try {
      const { page } = s;
      await open(page, "/recipe/66666");
      await see(page.getByRole("heading", { level: 1 }), "h1");
      includes(await page.getByRole("heading", { level: 1 }).first().innerText(), "<img src=x onerror=", "the markup is visible as literal text");
      equal(await page.locator("img[onerror]").count(), 0, "no injected <img onerror>");
      equal(await page.evaluate(() => window.__xss ?? null), null, "the payload did not run");
    } finally {
      await s.close();
    }
  });

  t.test("search: a recipe query lists TheMealDB results with links to /recipe/:id and the credit; no match shows an empty state", async () => {
    const s = await view(PHONE);
    try {
      const { page } = s;
      await open(page, "/search?q=arrabiata");
      await see(page.getByText("Recipes from TheMealDB").first(), "recipe results group");
      await see(page.locator('a[href^="/recipe/52771"]'), "result link to /recipe/52771");
      includes(await bodyText(page), "TheMealDB", "credit under the results");
      await open(page, "/search?q=zzqqxx");
      await settle(page);
      assert(!(await page.locator('a[href^="/recipe/"]').count()), "no recipe links for a query with no match");
    } finally {
      await s.close();
    }
  });

  t.test("unknown path shows the not-found view, not a blank page", async () => {
    const s = await view(PHONE);
    try {
      const res = await s.page.goto("/no-such-page", { waitUntil: "domcontentloaded" });
      equal(res.status(), 404, "unknown paths 404 (no catch-all rewrite)");
    } finally {
      await s.close();
    }
  });

  t.test("manifest: required members, 192 and 512 icons (+ maskable) that actually load; linked from every page; theme-color and apple-touch-icon present", async () => {
    const res = await fetch(ctx.url + "/manifest.webmanifest");
    equal(res.status, 200, "manifest status");
    includes(res.headers.get("content-type"), "manifest", "content-type");
    const m = await res.json();
    for (const k of ["name", "short_name", "start_url", "display", "icons", "id", "theme_color", "background_color"]) assert(m[k], `manifest.${k}`);
    equal(m.prefer_related_applications ?? false, false, "prefer_related_applications");
    const sizes = m.icons.map((i) => i.sizes);
    assert(sizes.includes("192x192") && sizes.includes("512x512"), `192 and 512 icons (got ${sizes})`);
    assert(m.icons.some((i) => /maskable/.test(i.purpose ?? "")), "a maskable icon");
    for (const icon of m.icons) {
      const r = await fetch(new URL(icon.src, ctx.url));
      equal(r.status, 200, `icon ${icon.src}`);
      includes(r.headers.get("content-type"), "image/", `icon ${icon.src} type`);
    }
    const s = await view(PHONE);
    try {
      const missing = [];
      for (const p of ["/", "/restaurants", "/saved", "/search", "/how-it-works", "/resources", "/guide/", "/auth/login.html", "/auth/register.html", "/auth/forgot.html", "/auth/mfa.html", "/console/", "/offline.html"]) {
        // Check the HTML the server sends: gated pages (/console/, /auth/mfa.html) redirect a signed-out
        // browser during load, which aborts a page.goto, but the served document must still link the manifest.
        const r = await fetch(ctx.url + p);
        const html = r.status === 200 ? await r.text() : "";
        if (!/<link rel="manifest" href="\/manifest\.webmanifest">/.test(html)) missing.push(p);
      }
      equal(missing.join(", "), "", "pages without <link rel=manifest href=/manifest.webmanifest> (pwa-installability: every page)");
      await open(s.page, "/");
      assert((await s.page.locator('link[rel="apple-touch-icon"]').count()) > 0, "apple-touch-icon");
      assert((await s.page.locator('meta[name="theme-color"]').count()) > 0, "theme-color");
      includes(await s.page.locator('meta[name="viewport"]').getAttribute("content"), "viewport-fit=cover", "viewport-fit");
      assert(!/user-scalable=no|maximum-scale/.test(await s.page.locator('meta[name="viewport"]').getAttribute("content")), "zoom not disabled");
    } finally {
      await s.close();
    }
  });

  t.test("iOS Safari, not installed: the Add to Home Screen help is offered; a desktop browser is not offered it", async () => {
    const ios = await view({ ...PHONE, userAgent: IOS_SAFARI_UA });
    try {
      await open(ios.page, "/");
      const btn = ios.page.getByRole("button", { name: "Install app" });
      await see(btn, "'Install app' button on an iOS user agent");
      await btn.click();
      const dialog = ios.page.getByRole("dialog", { name: "Install SoFlo Plates" });
      await see(dialog, "iOS install sheet");
      includes(await dialog.innerText(), "Add to Home Screen", "sheet explains Add to Home Screen");
      await ios.page.keyboard.press("Escape");
      await gone(dialog, "sheet closes on Escape");
    } finally {
      await ios.close();
    }
    const desk = await view(DESKTOP);
    try {
      await open(desk.page, "/");
      await settle(desk.page);
      // Chromium shows the button only when it has an install path: navigator.install() (new API) or beforeinstallprompt.
      const hasInstallApi = await desk.page.evaluate(() => typeof navigator.install === "function");
      equal(await desk.page.getByRole("button", { name: "Install app" }).isVisible(), hasInstallApi, "Install button on a non-iOS browser appears only with a real install path");
      const iosSheet = desk.page.getByRole("dialog", { name: "Install SoFlo Plates" });
      assert(!(await iosSheet.isVisible()), "the iOS help sheet is not shown on a non-iOS browser");
    } finally {
      await desk.close();
    }
  });
}
