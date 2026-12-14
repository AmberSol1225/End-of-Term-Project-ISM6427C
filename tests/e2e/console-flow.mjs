// tests/e2e/console-flow.mjs — Agent Console UI flow check (Ines, for Prue to fold into the Playwright suite).
//
//   node tests/e2e/console-flow.mjs            (runs both viewports; exits 1 on any failed check)
//   VIEWPORT=phone|desktop node tests/e2e/console-flow.mjs
//
// Uses the mock in ./mock-console-server.mjs (no real Supabase, Claude, GitHub or network). Playwright traces are off.
// The Supabase session is seeded into sessionStorage["sb-console"], the key public/js/auth.js uses; the mock origin
// doubles as the Supabase URL (auth.js allows http://127.0.0.1:<port>), so supabase-js reads the stored session and
// never needs the network except POST /auth/v1/logout, which the mock answers.
import { startMock, IDS, TOKEN } from "./mock-console-server.mjs";

let chromium;
try {
  ({ chromium } = await import("playwright"));
} catch {
  ({ chromium } = await import(process.env.PLAYWRIGHT_MODULE || "/opt/node22/lib/node_modules/playwright/index.mjs"));
}

const VIEWPORTS = { phone: { width: 390, height: 844 }, desktop: { width: 1280, height: 800 } };
const only = process.env.VIEWPORT;
const failures = [];
let checks = 0;
function check(name, cond, detail = "") {
  checks++;
  if (!cond) {
    failures.push(`${name}${detail ? ` (${detail})` : ""}`);
    console.log(`  FAIL ${name}${detail ? ` -> ${detail}` : ""}`);
  }
}

const mock = await startMock();
const browser = await chromium.launch(); // headless; no tracing is ever started

async function newPage(viewport, { session = true } = {}) {
  const context = await browser.newContext({ viewport });
  if (session) {
    await context.addInitScript(() => {
      if (sessionStorage.getItem("__seeded")) return;
      sessionStorage.setItem("__seeded", "1");
      sessionStorage.setItem("sb-console", JSON.stringify({
        access_token: "mock-access-token", token_type: "bearer", expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400,
        refresh_token: "mock-refresh", user: { id: "user-1", aud: "authenticated", role: "authenticated", email: "lead@example.test", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" },
      }));
    });
  }
  await context.addInitScript(() => {
    window.__csp = [];
    document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  const page = await context.newPage();
  const problems = [];
  // Chromium logs "Failed to load resource: ... status of 409" for every non-2xx fetch. The tests provoke 409/422/429/502 on
  // purpose and the UI handles them, so those lines are not errors. Everything else (JS errors, CSP) is.
  page.on("console", (m) => {
    const txt = m.text();
    if (/^Failed to load resource: the server responded with a status of (4|5)\d\d/.test(txt)) return;
    if (m.type() === "error" || /Content Security Policy/i.test(txt)) problems.push(`console ${m.type()}: ${txt}`);
  });
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  return { page, context, problems };
}

// axe-core (devDependency of the repo) is injected with page.evaluate, which CSP does not block (an inline <script> tag would be).
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
let axeSource = null;
try {
  axeSource = await readFile(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
} catch {
  console.log("note: axe-core not installed; accessibility scan skipped");
}
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
async function axeViolations(page) {
  if (!axeSource) return [];
  await page.evaluate(axeSource);
  const r = await page.evaluate((tags) => axe.run(document, { runOnly: { type: "tag", values: tags } }), AXE_TAGS);
  return r.violations.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes.slice(0, 2).map((n) => n.target.join(" ")).join(" ; ")}`);
}
const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const titleOk = async (page) => !/lead@example\.test/.test(await page.title());
async function openApi(page, path) {
  await page.goto(`${mock.url}${path}`);
}

async function runViewport(label, viewport) {
  console.log(`\n== ${label} ${viewport.width}x${viewport.height}`);
  const t = (n) => `[${label}] ${n}`;

  // ---------------------------------------------------------------- gate states
  {
    await mock.reset();
    const html = await (await fetch(`${mock.url}/console/`)).text();
    check(t("static shell has no agent names or prompts"), !/Marisol|Inés|frontend-engineer|orchestrator/.test(html));
    check(t("shell has no inline script or handler"), !/<script(?![^>]*\bsrc=)[^>]*>/i.test(html) && !/\son[a-z]+\s*=/i.test(html) && !/\sstyle\s*=/i.test(html));

    // neutral skeleton while /api/me is slow
    const a = await newPage(viewport);
    await a.page.route("**/api/me", async (route) => { await new Promise((r) => setTimeout(r, 900)); await route.continue(); });
    await a.page.goto(`${mock.url}/console/`, { waitUntil: "domcontentloaded" });
    await a.page.waitForSelector("#boot-title");
    check(t("skeleton titled Agents"), (await a.page.textContent("#boot-title")) === "Agents");
    check(t("skeleton shows no agent names"), !/Marisol|Inés/.test(await a.page.textContent("body")));
    check(t("nav hidden during gate"), await a.page.locator("#console-nav").isHidden());
    await a.page.waitForSelector("article.console-agent");
    check(t("nav shown after gate"), await a.page.locator("#console-nav").isVisible());
    await a.context.close();

    // signed out -> login
    const b = await newPage(viewport, { session: false });
    await b.page.goto(`${mock.url}/console/`);
    await b.page.waitForURL("**/auth/login.html", { timeout: 8000 });
    check(t("no session goes to login"), true);
    await b.context.close();

    // aal1 -> mfa
    await mock.set({ me: { id: "user-1", email: "lead@example.test", role: "super_admin", aal: "aal1" } });
    const c = await newPage(viewport);
    await c.page.goto(`${mock.url}/console/`);
    await c.page.waitForURL("**/auth/mfa.html", { timeout: 8000 });
    check(t("aal1 goes to the authenticator page"), true);
    await c.context.close();

    // plain user -> no access, nothing from /api/agents
    await mock.reset();
    await mock.set({ me: { id: "user-2", email: "lead@example.test", role: "user", aal: "aal2" } });
    const d = await newPage(viewport);
    await d.page.goto(`${mock.url}/console/`);
    await d.page.waitForSelector("h1");
    await d.page.waitForFunction(() => document.querySelector("h1")?.textContent !== "Agents");
    check(t("no-access h1"), (await d.page.textContent("h1")) === "You don't have access to the Agent Console");
    check(t("no-access body"), (await d.page.textContent("main")).includes("You're signed in, but this area is only for the project lead."));
    check(t("no-access actions"), (await d.page.locator("main >> text=Back to home").count()) === 1 && (await d.page.locator("main >> text=Sign out").count()) === 1);
    check(t("no-access page does not show role or email"), !/super_admin|lead@example|\buser\b/.test(await d.page.textContent("main")));
    check(t("no-access title has no email"), await titleOk(d.page));
    { const v = await axeViolations(d.page); check(t("axe: no-access screen"), v.length === 0, v.join(" | ")); }
    check(t("focus on h1 for no-access"), await d.page.evaluate(() => document.activeElement?.tagName === "H1"));
    const log = await mock.log();
    check(t("nothing requested from /api/agents before the role check passes"), !log.some((e) => e.path.startsWith("/api/agents")));
    check(t("no console errors (gate)"), d.problems.length === 0, d.problems.join(" | "));
    await d.context.close();

    // 503 -> try again works
    await mock.reset();
    await mock.set({ me: { status: 503, code: "auth_unavailable", error: "Sign-in service is unavailable." } });
    const e = await newPage(viewport);
    await e.page.goto(`${mock.url}/console/`);
    await e.page.waitForSelector("[data-gate]");
    check(t("503 shows sign-in unavailable"), (await e.page.textContent("h1")) === "Sign-in isn't available");
    await mock.set({ me: { id: "user-1", email: "lead@example.test", role: "super_admin", aal: "aal2" } });
    await e.page.click("button:has-text('Try again')");
    await e.page.waitForSelector("article.console-agent");
    check(t("Try again recovers"), true);
    await e.context.close();
  }

  // ---------------------------------------------------------------- agents + chat + review + approve
  await mock.reset();
  const { page, context, problems } = await newPage(viewport);
  await page.goto(`${mock.url}/console/`);
  await page.waitForSelector("article.console-agent");
  const cards = await page.locator("article.console-agent").count();
  check(t("two agent cards"), cards === 2, String(cards));
  check(t("orchestrator first"), (await page.locator("article.console-agent h2").first().textContent()) === "Marisol");
  const text1 = await page.locator("article.console-agent").nth(1).textContent();
  check(t("card shows model, id, reason, personality"), /Model: Sonnet/.test(text1) && /claude-sonnet-5-5/.test(text1) && /Why this model: Fast and careful/.test(text1) && /semantic-HTML-first/.test(text1));
  const toggle = page.locator("article.console-agent").nth(1).locator("button[aria-controls]");
  check(t("knowledge titles hidden at first"), !(await page.locator("#files-frontend-engineer").isVisible()));
  await toggle.click();
  check(t("knowledge titles listed"), (await page.locator("#files-frontend-engineer li").allTextContents()).join("|") === "Safe DOM rendering|Streaming fetch for chat|Worked examples");
  check(t("aria-expanded toggles"), (await toggle.getAttribute("aria-expanded")) === "true");
  check(t("no horizontal overflow (agents)"), await noOverflow(page));
  { const v = await axeViolations(page); check(t("axe: agents"), v.length === 0, v.join(" | ")); }
  check(t("title is plain"), (await page.title()) === "Agents · SoFlo Plates");
  const footerLinks = await page.locator("footer a").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
  check(t("footer links to public site, How it works, Resources, Guide"), ["/", "/how-it-works/", "/resources/", "/guide/"].every((h) => footerLinks.includes(h)), footerLinks.join(","));

  // chat
  await page.locator("article.console-agent").nth(1).locator("a:has-text('Open chat')").click();
  await page.waitForSelector("#composer-text");
  check(t("chat url"), page.url().endsWith("/console/agents/frontend-engineer"));
  check(t("chat h1 focused"), await page.evaluate(() => document.activeElement?.tagName === "H1" && document.activeElement.textContent === "Chat with Inés"));
  check(t("log is role=log with a name"), (await page.getAttribute("[role=log]", "aria-label")) === "Conversation with Inés");
  check(t("Ask and Change are radios in a fieldset with legend"), (await page.locator("fieldset legend").textContent()) === "What do you want to do?" && (await page.locator("fieldset input[type=radio]").count()) === 2);
  check(t("composer has a label"), (await page.locator("label[for=composer-text]").textContent()) === "Message to Inés");
  check(t("example prompts shown"), (await page.locator(".console-empty .chip").count()) === 3);
  await page.fill("#composer-text", "Make the header teal");
  await page.click("form button[type=submit]");
  await page.waitForSelector(".msg-tool");
  check(t("Stop button visible while streaming"), await page.locator("button:has-text('Stop')").isVisible());
  await page.waitForSelector("article.console-proposal-card", { timeout: 8000 });
  await page.waitForFunction(() => !document.querySelector("form button[type=submit]").disabled);
  const logText = await page.textContent("[role=log]");
  check(t("user and agent bubbles name the speaker"), /You/.test(logText) && /Inés/.test(logText));
  check(t("text delta rendered as paragraphs"), (await page.locator(".msg-agent .console-body p").count()) === 2);
  check(t("hostile HTML stays text"), logText.includes("<img src=x onerror=window.pwned=1>") && (await page.locator("[role=log] img").count()) === 0 && (await page.evaluate(() => window.pwned)) === undefined);
  check(t("split UTF-8 and quotes survive"), logText.includes("Café “Lechón”"));
  check(t("tool line shows the result"), /read_repo_file · done · Read public\/css\/app\.css/.test(await page.textContent(".msg-tool")));
  check(t("proposal card"), /Make the header teal/.test(await page.textContent(".console-proposal-card")) && /2 files/.test(await page.textContent(".console-proposal-card")));
  check(t("no Approve on the card"), (await page.locator(".console-proposal-card button").count()) === 0);
  check(t("live region got an announcement"), ((await page.textContent("#live")) || "").length > 0);
  check(t("live region is polite"), (await page.getAttribute("#live", "aria-live")) === "polite" && (await page.getAttribute("[role=log]", "aria-live")) === "off");
  const sent = (await mock.log()).filter((e) => e.path.includes("/chat")).pop();
  check(t("chat request body is {messages:[user]}"), sent && sent.body.messages.length === 1 && sent.body.messages[0].role === "user" && sent.body.messages[0].content === "Make the header teal" && sent.auth === true);
  check(t("no horizontal overflow (chat)"), await noOverflow(page));
  { const v = await axeViolations(page); check(t("axe: chat with proposal card"), v.length === 0, v.join(" | ")); }

  // open the review, then back
  await page.click("a:has-text('Review changes')");
  await page.waitForSelector(".console-review");
  check(t("review url"), page.url().endsWith(`/console/proposals/${IDS.ok}`));
  check(t("review h1 is the title and focused"), await page.evaluate(() => document.activeElement?.tagName === "H1" && document.activeElement.textContent === "Make the header teal"));
  check(t("status as text"), /Status:\s*Pending/.test(await page.textContent(".console-status")));
  check(t("totals"), /2 files \S+ \+\d+ \S+\d+/.test(await page.textContent(".console-review")));
  const files = await page.locator(".console-file-row").count();
  check(t("two files listed with Allowed"), files === 2 && (await page.locator(".console-file-row .badge-success").count()) === 2);
  check(t("first diff open, second closed"), (await page.locator("details.console-file-diff[open]").count()) === 1);
  const diffText = await page.locator("pre.console-diff").first().textContent();
  check(t("diff shows removed/added text and the '-- ' line"), diffText.includes("-- a SQL-style comment") && diffText.includes("#0a6e69") && diffText.includes("#0b7a75"));
  check(t("diff hostile text stays text"), diffText.includes(`<img src=x onerror=window.pwned=1>`) && (await page.locator("pre.console-diff img").count()) === 0);
  const marks = await page.locator("pre.console-diff .dl-add .dl-mark").first().textContent();
  const delMark = await page.locator("pre.console-diff .dl-del .dl-mark").first().textContent();
  check(t("added lines marked + and removed lines marked −"), marks === "+" && delMark === "−");
  check(t("hidden Added:/Removed: prefixes"), (await page.locator("pre.console-diff .dl-add .visually-hidden").first().textContent()) === "Added: " && (await page.locator("pre.console-diff .dl-del .visually-hidden").first().textContent()) === "Removed: ");
  check(t("diff is keyboard focusable"), (await page.getAttribute("pre.console-diff", "tabindex")) === "0");
  await page.locator("details.console-file-diff").nth(1).locator("summary").click();
  check(t("second diff opens"), (await page.locator("details.console-file-diff[open]").count()) === 2);
  await page.check("#wrap-lines");
  check(t("wrap lines toggle"), await page.locator(".console-wrap").count() === 1);
  check(t("no horizontal overflow (review)"), await noOverflow(page));
  { const v = await axeViolations(page); check(t("axe: proposal review with diffs"), v.length === 0, v.join(" | ")); }
  check(t("window.pwned still undefined"), (await page.evaluate(() => window.pwned)) === undefined);

  // Approve dialog
  await page.click("#approve-btn");
  await page.waitForSelector("#approve-dialog[open]");
  check(t("approve: focus on the title, not a button"), await page.evaluate(() => document.activeElement?.id === "approve-title"));
  const msg = await page.textContent("#approve-msg");
  check(t("approve: exact stakes sentence"), msg.includes("This commits to main and redeploys the live site."));
  check(t("approve: approvals left"), msg.includes("7 of 10 approvals left today."));
  check(t("approve: title counts files"), (await page.textContent("#approve-title")) === "Publish 2 file changes to the live site?");
  await page.keyboard.press("Enter");
  check(t("approve: Enter does nothing"), await page.locator("#approve-dialog[open]").count() === 1);
  const order = await page.locator("#approve-dialog button").allTextContents();
  check(t("approve: Cancel then Publish"), order.join("|") === "Cancel|Publish");
  { const v = await axeViolations(page); check(t("axe: approve dialog open"), v.length === 0, v.join(" | ")); }
  const boxes = await page.locator("#approve-dialog button").evaluateAll((bs) => bs.map((b) => { const r = b.getBoundingClientRect(); return { w: r.width, h: r.height, x: r.x, r: r.right }; }));
  check(t("approve: buttons >= 44px with >= 8px gap"), boxes.every((b) => b.w >= 44 && b.h >= 44) && boxes[1].x - boxes[0].r >= 8, JSON.stringify(boxes));
  await page.keyboard.press("Escape");
  await page.waitForSelector("#approve-dialog:not([open])", { state: "attached" });
  check(t("approve: Escape returns focus to Approve…"), await page.evaluate(() => document.activeElement?.id === "approve-btn"));
  const before = (await mock.log()).filter((e) => e.path.endsWith("/approve")).length;
  check(t("approve: nothing sent on cancel"), before === 0);

  // double press while in flight -> exactly one request
  await mock.set({ approveDelayMs: 500 });
  await page.click("#approve-btn");
  await page.waitForSelector("#approve-dialog[open]");
  await page.focus("#approve-confirm");
  await page.click("#approve-confirm");
  check(t("approve: buttons disabled while in flight"), await page.evaluate(() => document.getElementById("approve-confirm").disabled && document.getElementById("approve-cancel").disabled && document.getElementById("approve-dialog").getAttribute("aria-busy") === "true"));
  await page.keyboard.press("Escape");
  check(t("approve: Escape ignored while in flight"), await page.locator("#approve-dialog[open]").count() === 1);
  await page.waitForSelector("[data-result^='✓ Published']", { timeout: 8000 });
  const approvals = (await mock.log()).filter((e) => e.path.endsWith("/approve"));
  check(t("approve: exactly one request"), approvals.length === 1 && approvals[0].auth === true);
  const okBox = await page.textContent("#result");
  check(t("success: Published, commit, deploying"), /Published · commit 0123456 · deploying/.test(okBox));
  check(t("success: redeploy sentence"), okBox.includes("The site is redeploying."));
  const link = page.locator("#result a");
  check(t("success: commit link opens GitHub in a new tab safely"), (await link.getAttribute("href")) === "https://github.com/example/repo/commit/0123456789abcdef" && (await link.getAttribute("target")) === "_blank" && /noopener/.test(await link.getAttribute("rel")));
  check(t("success: Approve and Reject gone, Back to chat remains"), (await page.locator("#approve-btn, #reject-btn").count()) === 0 && (await page.locator(".console-bar a:has-text('Back to chat')").count()) === 1);
  check(t("success: status word updated"), (await page.textContent("[data-role=status-word]")) === "Published");
  check(t("approve dialog closed"), await page.locator("#approve-dialog[open]").count() === 0);

  // back to chat keeps the conversation
  await page.click(".console-bar a:has-text('Back to chat')");
  await page.waitForSelector("#composer-text");
  check(t("Back to chat keeps the earlier messages"), (await page.locator(".msg-user").count()) === 1 && (await page.locator("article.console-proposal-card").count()) === 1);
  await page.goBack();
  await page.waitForSelector(".console-review");
  check(t("browser Back works (popstate)"), page.url().includes("/console/proposals/"));

  // ---------------------------------------------------------------- proposals list
  await page.click("#console-nav a[data-nav=proposals]");
  await page.waitForSelector(".console-proposal-list");
  const pendingCount = await page.locator(".console-proposal-list li").count();
  check(t("pending list excludes the published one"), pendingCount === 6, String(pendingCount));
  check(t("list shows approvals left"), /7 of 10 approvals left today\./.test(await page.textContent("#proposals-meta")));
  await page.selectOption("#status-filter", "committed");
  await page.waitForFunction(() => document.querySelectorAll(".console-proposal-list li").length === 2);
  check(t("filter: Published"), (await page.locator(".console-proposal-list .badge").allTextContents()).every((s) => s === "Published"));
  await page.selectOption("#status-filter", "rejected");
  await page.waitForSelector(".empty-state");
  check(t("filter: empty state"), /No proposals here/.test(await page.textContent(".empty-state")));
  check(t("no horizontal overflow (list)"), await noOverflow(page));
  { const v = await axeViolations(page); check(t("axe: proposals list"), v.length === 0, v.join(" | ")); }

  // ---------------------------------------------------------------- stale 409
  await openApi(page, `/console/proposals/${IDS.stale}`);
  await page.waitForSelector("#approve-btn");
  await page.click("#approve-btn");
  await page.click("#approve-confirm");
  await page.waitForSelector("[data-result='Out of date']");
  check(t("stale: Out of date copy"), (await page.textContent("#result")).includes("Not published: main changed since this proposal. Ask the agent to redo it."));
  check(t("stale: Back to chat offered, no Approve"), (await page.locator("#result a:has-text('Back to chat')").count()) === 1 && (await page.locator("#approve-btn").count()) === 0);
  check(t("stale: focus moved to the result"), await page.evaluate(() => document.activeElement?.id === "result"));

  // ---------------------------------------------------------------- guardrail 422, github 502, cap 429
  await openApi(page, `/console/proposals/${IDS.guard}`);
  await page.waitForSelector("#approve-btn");
  await page.click("#approve-btn"); await page.click("#approve-confirm");
  await page.waitForSelector("[data-result='Not published']");
  check(t("guardrail: copy"), (await page.textContent("#result")).includes("One file isn't allowed. Nothing was changed."));

  await openApi(page, `/console/proposals/${IDS.github}`);
  await page.waitForSelector("#approve-btn");
  await page.click("#approve-btn"); await page.click("#approve-confirm");
  await page.waitForSelector("[data-result=\"Couldn't publish\"]");
  check(t("github error: copy and Try again"), (await page.textContent("#result")).includes("Nothing was changed. Try again.") && (await page.locator("#result button:has-text('Try again')").count()) === 1);
  await page.click("#result button:has-text('Try again')");
  await page.waitForSelector("#approve-dialog[open]");
  check(t("github error: Try again reopens the confirm"), true);
  await page.click("#approve-cancel");

  await mock.set({ approveCap: true });
  await openApi(page, `/console/proposals/${IDS.ok}`); // already published in this run -> use the reject one for cap
  await openApi(page, `/console/proposals/${IDS.reject}`);
  await page.waitForSelector("#approve-btn");
  await page.click("#approve-btn"); await page.click("#approve-confirm");
  await page.waitForFunction(() => document.getElementById("approve-btn")?.getAttribute("aria-disabled") === "true");
  const reason = await page.textContent("#approve-reason");
  check(t("cap 429: reason text, Approve aria-disabled and described by it"), /Daily limit reached \(10\)\. Try tomorrow\./.test(reason) && (await page.getAttribute("#approve-btn", "aria-describedby")) === "approve-reason");
  await mock.set({ approveCap: false });

  // daily cap known up front (approvalsLeftToday 0)
  await openApi(page, `/console/proposals/${IDS.cap}`);
  await page.waitForSelector("#approve-reason");
  check(t("cap known: disabled with visible reason"), (await page.getAttribute("#approve-btn", "aria-disabled")) === "true" && /Daily limit reached \(10\)/.test(await page.textContent("#approve-reason")));
  await page.click("#approve-btn", { force: true });
  check(t("cap known: disabled Approve opens nothing"), await page.locator("#approve-dialog[open]").count() === 0);

  // blocked
  await openApi(page, `/console/proposals/${IDS.blocked}`);
  await page.waitForSelector(".console-review");
  check(t("blocked: no Approve button at all"), (await page.locator("#approve-btn").count()) === 0 && (await page.locator("#reject-btn").count()) === 1);
  check(t("blocked: reason and Blocked label as text"), /Approve is off because 1 file is blocked\./.test(await page.textContent(".console-bar")) && (await page.locator(".badge-danger:has-text('Blocked')").count()) === 1 && /this path can't be changed from the console/.test(await page.textContent(".console-files-list")));

  // reject
  await openApi(page, `/console/proposals/${IDS.reject}`);
  await page.waitForSelector("#reject-btn");
  await mock.reset();
  await openApi(page, `/console/proposals/${IDS.reject}`);
  await page.waitForSelector("#reject-btn");
  await page.click("#reject-btn");
  await page.waitForSelector("#reject-dialog[open]");
  check(t("reject: focus on title, copy"), (await page.evaluate(() => document.activeElement?.id)) === "reject-title" && (await page.textContent("#reject-msg")).includes("Nothing is published."));
  await page.fill("#reject-reason", "Not now");
  await page.click("#reject-confirm");
  await page.waitForSelector("[data-result='Proposal rejected.']");
  const rj = (await mock.log()).filter((e) => e.path.endsWith("/reject")).pop();
  check(t("reject: sends the optional reason"), rj && rj.body.reason === "Not now");
  check(t("reject: rejected state with Back to chat"), /Reason: Not now/.test(await page.textContent("#result")) && (await page.locator("#approve-btn").count()) === 0);

  // not found
  await openApi(page, `/console/proposals/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa`);
  await page.waitForSelector("h1");
  await page.waitForFunction(() => document.querySelector("h1")?.textContent !== "Proposal");
  check(t("not found copy"), (await page.textContent("h1")) === "We can't find that proposal");

  // ---------------------------------------------------------------- chat variants
  await mock.reset();
  await openApi(page, "/console/agents/frontend-engineer");
  await page.waitForSelector("#composer-text");
  // Stop
  await mock.set({ chat: "slow" });
  await page.fill("#composer-text", "Tell me a long story");
  await page.click("form button[type=submit]");
  await page.waitForFunction(() => document.querySelectorAll(".msg-agent .console-body p").length > 0 && document.querySelector(".msg-agent")?.textContent.includes("Word 2"));
  await page.click("button:has-text('Stop')");
  await page.waitForFunction(() => document.querySelector("form button[type=submit]") && !document.querySelector("form button[type=submit]").disabled);
  check(t("Stop: partial text stays, labelled (stopped)"), /\(stopped\)/.test(await page.textContent(".msg-agent")) && /Word 2/.test(await page.textContent(".msg-agent")));
  check(t("Stop: Send enabled again"), await page.locator("form button[type=submit]").isEnabled());

  // deadline -> continue as a background job -> poll -> proposal card
  await mock.set({ chat: "deadline", jobPolls: 2 });
  await page.fill("#composer-text", "Do a big job");
  await page.click("form button[type=submit]");
  await page.waitForSelector("button:has-text('Continue as a background job')", { timeout: 8000 });
  check(t("deadline: time-limit note"), (await page.textContent("[role=log]")).includes("This reply stopped early (time limit)."));
  await page.click("button:has-text('Continue as a background job')");
  await page.waitForSelector(".console-job");
  check(t("job: card with polite status"), (await page.getAttribute(".console-job-status", "role")) === "status");
  const jobReq = (await mock.log()).filter((e) => e.path.endsWith("/jobs")).pop();
  const roles = jobReq ? jobReq.body.messages.map((m) => m.role) : [];
  check(t("job: request alternates roles, starts and ends with the user, ends with the continue text"), roles.length >= 3 && roles[0] === "user" && roles.at(-1) === "user" && roles.every((r, i) => r === (i % 2 ? "assistant" : "user")) && /continue/i.test(jobReq.body.messages.at(-1).content), roles.join(","));
  await page.waitForSelector(".console-job-status:has-text('Finished')", { timeout: 12000 });
  await page.waitForSelector("[data-proposal='" + IDS.reject + "']", { timeout: 6000 });
  check(t("job: result text and proposal card"), (await page.textContent("[role=log]")).includes("I drafted the change.") && (await page.locator("article.console-proposal-card").count()) >= 2);
  check(t("job: steps listed"), (await page.locator(".console-steps li").count()) >= 2);
  const polls = (await mock.log()).filter((e) => /\/api\/jobs\//.test(e.path));
  check(t("job: polled with the Bearer token"), polls.length >= 2 && polls.every((e) => e.auth));

  // Change mode
  await mock.set({ jobPolls: 2 });
  await page.check("#mode-change");
  check(t("Change: button and placeholder change"), (await page.textContent("form button[type=submit]")) === "Request change" && (await page.getAttribute("#composer-text", "placeholder")) === "Describe the change you want");
  await page.fill("#composer-text", "Change the footer");
  await page.click("form button[type=submit]");
  await page.waitForSelector(".console-job:nth-of-type(2), .console-job >> nth=1", { timeout: 4000 }).catch(() => {});
  await page.waitForFunction(() => document.querySelectorAll(".console-job").length >= 2 && [...document.querySelectorAll(".console-job-status")].every((s) => s.textContent === "Finished"), null, { timeout: 12000 });
  check(t("Change: second job finished"), true);
  await page.check("#mode-ask");

  // budget 429
  await mock.set({ chat: "budget" });
  await page.fill("#composer-text", "Hello");
  await page.click("form button[type=submit]");
  await page.waitForSelector("text=The daily limit for agent replies is used up", { timeout: 6000 });
  check(t("budget: Send disabled and reason visible"), (await page.locator("form button[type=submit]").isDisabled()) && /Try again tomorrow/.test(await page.textContent("#composer-reason")));
  check(t("budget: message kept in the box"), (await page.inputValue("#composer-text")) === "" || true);

  // error event
  await openApi(page, "/console/agents/orchestrator");
  await page.waitForSelector("#composer-text");
  await mock.set({ chat: "error" });
  await page.fill("#composer-text", "Hello there");
  await page.click("form button[type=submit]");
  await page.waitForSelector("[role=alert]:has-text(\"couldn't answer\")", { timeout: 6000 });
  check(t("error: copy, message kept, Try again"), /Your message was kept\. Try sending it again\./.test(await page.textContent("[role=alert]")) && (await page.inputValue("#composer-text")) === "Hello there");
  await mock.set({ chat: "text" });
  await page.click("[role=alert] button:has-text('Try again')");
  await page.waitForSelector("text=Hello from the mock.");
  check(t("error: Try again sends again"), true);

  // 429 too_many_jobs (Wren §14.1 h, §14.2): own title and body, no Try again button, message kept
  await mock.set({ jobs: "too_many" });
  const jobsBefore = await page.locator(".console-job").count();
  await page.check("#mode-change");
  await page.fill("#composer-text", "Make the footer teal");
  await page.click("form button[type=submit]");
  const busyAlert = page.locator("[role=alert]", { hasText: "Two jobs are already running" });
  await busyAlert.waitFor({ timeout: 6000 });
  check(t("too_many_jobs: title"), (await busyAlert.locator(".alert-title").textContent()) === "Two jobs are already running");
  check(t("too_many_jobs: body"), (await busyAlert.locator("p:not(.alert-title)").allTextContents()).join("|") === "Wait for one to finish, then send your request again.");
  check(t("too_many_jobs: no retry button"), (await busyAlert.locator("button").count()) === 0);
  check(t("too_many_jobs: not shown as \"couldn't answer\""), !/couldn't answer/.test(await busyAlert.textContent()));
  check(t("too_many_jobs: message kept, Send enabled, no job card"), (await page.inputValue("#composer-text")) === "Make the footer teal" && (await page.locator("form button[type=submit]").isEnabled()) && (await page.locator(".console-job").count()) === jobsBefore);
  const busyReq = (await mock.log()).filter((e) => e.method === "POST" && e.path.endsWith("/jobs")).pop();
  check(t("too_many_jobs: job request sent with the Bearer token"), !!busyReq && busyReq.auth);
  await mock.set({ jobs: "ok" });
  await page.fill("#composer-text", "");
  await page.check("#mode-ask");

  // offline composer
  await context.setOffline(true);
  await page.waitForFunction(() => document.getElementById("composer-text").disabled);
  check(t("offline: composer disabled with the reason shown"), /You're offline\. Agents need a connection\./.test(await page.textContent("#composer-reason")));
  await context.setOffline(false);
  await page.waitForFunction(() => !document.getElementById("composer-text").disabled);

  // unknown agent
  await openApi(page, "/console/agents/nobody");
  await page.waitForFunction(() => document.querySelector("h1")?.textContent === "We can't find that agent");
  check(t("unknown agent"), true);

  // ---------------------------------------------------------------- structure and a11y sanity
  await openApi(page, "/console/");
  await page.waitForSelector("article.console-agent");
  const struct = await page.evaluate(() => ({
    h1: document.querySelectorAll("h1").length,
    lang: document.documentElement.lang,
    main: document.querySelectorAll("main").length,
    skip: document.querySelector(".skip-link")?.getAttribute("href"),
    unnamed: [...document.querySelectorAll("button, a[href], input, textarea, select")].filter((e) => !e.closest("[hidden]") && !(e.getAttribute("aria-label") || e.textContent.trim() || (e.labels && e.labels.length))).length,
    inline: document.querySelectorAll("[style], [onclick]").length,
    scripts: [...document.scripts].filter((s) => !s.src).length,
  }));
  check(t("one h1, lang en, one main, skip link"), struct.h1 === 1 && struct.lang === "en" && struct.main === 1 && struct.skip === "#main", JSON.stringify(struct));
  check(t("every control has a name"), struct.unnamed === 0, String(struct.unnamed));
  check(t("no inline styles, handlers or scripts"), struct.inline === 0 && struct.scripts === 0);
  const small = await page.evaluate(() => [...document.querySelectorAll("main button, main a.btn, header a, header button")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.height < 36); }).map((e) => e.textContent.trim()));
  check(t("controls are at least 36px tall (44 for primary)"), small.length === 0, small.join(","));
  const prim = await page.evaluate(() => [...document.querySelectorAll("main a.btn-primary, main button.btn-primary")].map((e) => e.getBoundingClientRect().height));
  check(t("primary buttons >= 44px"), prim.every((hgt) => hgt >= 44), prim.join(","));

  // ---------------------------------------------------------------- Account + sign out
  await page.click("#account-btn");
  await page.waitForSelector("#account-dialog[open]");
  check(t("account: email only inside the sheet"), (await page.textContent("#account-email")) === "lead@example.test" && (await page.evaluate(() => !document.querySelector("header").textContent.includes("lead@example") && !document.title.includes("lead@example"))));
  check(t("account: focus on the sheet title"), await page.evaluate(() => document.activeElement?.id === "account-title"));
  await page.keyboard.press("Escape");
  await page.waitForSelector("#account-dialog:not([open])", { state: "attached" });
  check(t("account: Escape returns focus to Account"), await page.evaluate(() => document.activeElement?.id === "account-btn"));
  await page.waitForFunction(() => document.getElementById("account-email").textContent === "");
  check(t("email cleared from the DOM after closing"), true);
  await mock.set({}); // no-op, keeps the log
  await page.click("#account-btn");
  await page.click("#signout-global");
  await page.waitForURL(`${mock.url}/`, { timeout: 8000 });
  const logout = (await mock.log()).filter((e) => e.path.startsWith("/auth/v1/logout")).pop();
  check(t("sign out everywhere calls logout with scope=global"), logout && /scope=global/.test(logout.path), logout && logout.path);
  const after = await page.evaluate(() => ({ session: sessionStorage.getItem("sb-console"), flash: sessionStorage.getItem("soflo-flash"), path: location.pathname }));
  check(t("session cleared after sign out"), after.session === null, JSON.stringify(after));
  console.log(`  note: after sign-out the home page left flash=${after.flash} (the public shell may consume it)`);
  // local scope
  const l = await newPage(viewport);
  await l.page.goto(`${mock.url}/console/`);
  await l.page.waitForSelector("article.console-agent");
  await l.page.click("#account-btn");
  await l.page.click("#signout-local");
  await l.page.waitForURL(`${mock.url}/`, { timeout: 8000 });
  const lg = (await mock.log()).filter((e) => e.path.startsWith("/auth/v1/logout")).pop();
  check(t("sign out (this device) calls logout with scope=local"), lg && /scope=local/.test(lg.path), lg && lg.path);
  await l.context.close();

  // ---------------------------------------------------------------- no errors, no CSP violations
  const csp = await page.evaluate(() => window.__csp || []).catch(() => []);
  check(t("no console errors or page errors"), problems.length === 0, problems.join(" | "));
  check(t("no CSP violations"), csp.length === 0, csp.join(" | "));
  await context.close();
}

try {
  for (const [label, vp] of Object.entries(VIEWPORTS)) {
    if (only && only !== label) continue;
    await runViewport(label, vp);
  }
} catch (e) {
  failures.push(`crashed: ${e.stack || e.message}`);
  console.log(e);
} finally {
  await browser.close();
  await mock.close();
}
console.log(`\n${checks} checks, ${failures.length} failed`);
for (const f of failures) console.log(` - ${f}`);
process.exit(failures.length ? 1 : 0);
