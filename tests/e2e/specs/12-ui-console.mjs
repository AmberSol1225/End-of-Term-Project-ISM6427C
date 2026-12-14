// Browser: sign-in through the fake Supabase, the role gate, the Agent Console chat, the proposal diff and Approve,
// with the fake Claude and the fake GitHub. Copy: docs/ux/flows-and-copy.md and public/js/console/*.
import { assert, equal, includes } from "../lib/harness.mjs";
import { DESKTOP, PHONE, gone, noHorizontalScroll, open, see } from "../lib/ui.mjs";
import { PASSWORD, TOTP_CODE, USERS } from "../../fakes/supabase.mjs";

export default function (t, ctx) {
  const signedIn = (key, opts = PHONE, aal = "aal2") => ctx.sessionFor(key, aal).then((session) => ctx.newPage({ session, ...opts }));
  const noAgentsCall = (page) => {
    const calls = [];
    page.on("request", (r) => { if (/\/api\/(agents|proposals|chat)/.test(r.url())) calls.push(r.url()); });
    return calls;
  };

  t.test("signed out: /console/ sends the visitor to the sign-in page and calls no console API", async () => {
    const s = await ctx.newPage(PHONE);
    try {
      const calls = noAgentsCall(s.page);
      await open(s.page, "/console/");
      await s.page.waitForURL(/\/auth\/login/, { timeout: 8000 });
      await see(s.page.getByRole("heading", { level: 1, name: "Sign in" }), "Sign in heading");
      equal(calls.length, 0, "console API calls while signed out");
    } finally { await s.close(); }
  });

  for (const key of ["admin", "user"]) {
    t.test(`${key} role: 'You don't have access to the Agent Console', no agent list requested`, async () => {
      const s = await signedIn(key);
      try {
        const calls = noAgentsCall(s.page);
        await open(s.page, "/console/");
        await see(s.page.getByRole("heading", { name: "You don't have access to the Agent Console" }), "no-access heading");
        equal(calls.length, 0, "agents/proposals/chat requests");
        const text = await s.page.evaluate(() => document.body.innerText);
        assert(!/super_admin|\badmin\b/.test(text.replace(/Agent Console/g, "")), "the role name is not shown");
        assert(!text.includes(USERS[key].email), "the email is not shown on the no-access screen");
      } finally { await s.close(); }
    });
  }

  t.test("signed in without a profile: 'Your account isn't set up yet'", async () => {
    const s = await signedIn("noProfile");
    try {
      await open(s.page, "/console/");
      await see(s.page.getByText("Your account isn't set up yet").first(), "account not set up");
    } finally { await s.close(); }
  });

  t.test("super_admin with only a password session (aal1) is sent to the authenticator page", async () => {
    const s = await signedIn("superAal1", PHONE, "aal1");
    try {
      await open(s.page, "/console/");
      await s.page.waitForURL(/\/auth\/mfa/, { timeout: 8000 });
    } finally { await s.close(); }
  });

  t.test("login form: wrong password shows plain copy; then password + authenticator code opens the console", async () => {
    const s = await ctx.newPage(PHONE);
    try {
      const { page } = s;
      await open(page, "/auth/login.html");
      await page.getByLabel("Email").fill(USERS.superAal2.email);
      await page.getByLabel("Password", { exact: false }).first().fill("not-the-password");
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await see(page.getByText(/That email and password don't match/), "wrong-password message");
      await page.getByLabel("Password", { exact: false }).first().fill(PASSWORD);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      // a super_admin with an enrolled factor is asked for the six-digit code
      await page.waitForURL(/\/auth\/mfa/, { timeout: 8000 });
      await page.locator("#challenge-code").fill("000000");
      await page.locator('form[data-form="mfa-challenge"] button[type=submit]').click();
      await see(page.getByText("That code didn't work"), "wrong code message");
      await page.locator("#challenge-code").fill(TOTP_CODE);
      await page.locator('form[data-form="mfa-challenge"] button[type=submit]').click();
      await page.waitForURL(/\/console\/?$/, { timeout: 10000 });
      await see(page.getByRole("heading", { level: 1, name: "Agents" }), "Agents heading");
    } finally { await s.close(); }
  });

  t.test("super_admin without a factor can enrol one (QR, key, code) and reaches the console", async () => {
    const s = await ctx.newPage(PHONE);
    try {
      const { page } = s;
      await open(page, "/auth/login.html");
      await page.getByLabel("Email").fill(USERS.superEnrol.email);
      await page.getByLabel("Password", { exact: false }).first().fill(PASSWORD);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await page.waitForURL(/\/auth\/mfa/, { timeout: 8000 });
      await see(page.locator("#qr-heading"), "set-up section with the QR code");
      await see(page.locator("#key-heading"), "text key for people who cannot scan");
      await page.locator("#code").fill(TOTP_CODE);
      await page.getByRole("button", { name: "Confirm and continue" }).click();
      await page.waitForURL(/\/console\/?$/, { timeout: 10000 });
    } finally { await s.close(); }
  });

  for (const [label, opts] of [["phone", PHONE], ["desktop", DESKTOP]]) {
    t.test(`console agents (${label}): Marisol first, every agent has Open chat, no sideways scroll`, async () => {
      const s = await signedIn("superAal2", opts);
      try {
        await open(s.page, "/console/");
        await see(s.page.getByRole("heading", { level: 1, name: "Agents" }), "Agents heading");
        await see(s.page.getByRole("link", { name: "Open chat with Marisol" }), "chat link for Marisol");
        const names = await s.page.locator("main h2").allInnerTexts();
        equal(names[0], "Marisol", "first agent");
        assert(names.length >= 14, `at least 14 agents listed, got ${names.length}`);
        await noHorizontalScroll(s.page, `console agents ${label}`);
        equal(s.external.length, 0, "third-party requests: " + s.external.join(", "));
      } finally { await s.close(); }
    });
  }

  t.test("chat (Ask): the reply streams into a live log region", async () => {
    const s = await signedIn("superAal2");
    try {
      const { page } = s;
      await open(page, "/console/agents/orchestrator");
      await see(page.getByRole("heading", { level: 1, name: "Chat with Marisol" }), "chat heading");
      assert((await page.locator("[role=log]").count()) >= 1, "the conversation is a role=log region");
      await page.getByRole("textbox").fill("hello");
      await page.getByRole("button", { name: "Send" }).click();
      await see(page.locator("[role=log]").getByText("Hello from the fake agent."), "streamed reply");
      equal(s.errors.length, 0, "page errors: " + s.errors.join("; "));
    } finally { await s.close(); }
  });

  t.test("change request -> proposal diff -> Approve dialog -> Publish: one commit on the fake GitHub main with exactly that file", async () => {
    ctx.claude.presets.set("ui-ok", { title: "Add an e2e note", summary: "Adds one docs file.", changes: [{ path: "docs/e2e-ui-note.md", content: "# Note\n\nfrom the browser test\n" }] });
    const before = ctx.github.head();
    const s = await signedIn("superAal2");
    try {
      const { page } = s;
      await open(page, "/console/agents/orchestrator");
      await page.getByText("Change", { exact: true }).click();
      await page.getByRole("textbox").fill("[[propose:@ui-ok]]");
      await page.getByRole("button", { name: "Request change" }).click();
      await page.getByRole("link", { name: /Review changes/ }).click({ timeout: 30000 });
      await see(page.getByRole("heading", { level: 1, name: "Add an e2e note" }), "proposal title");
      await see(page.getByRole("heading", { level: 3, name: "docs/e2e-ui-note.md" }), "diff of the file");
      await see(page.getByText("Allowed").first(), "allowed badge");
      await page.getByRole("button", { name: /^Approve/ }).click();
      const dialog = page.getByRole("dialog");
      await see(dialog.getByRole("heading", { name: /Publish .* to the live site\?/ }), "confirm dialog title");
      await page.keyboard.press("Escape");
      await gone(dialog, "dialog after Escape");
      const opener = await page.evaluate(() => document.activeElement?.textContent ?? "");
      assert(/Approve/.test(opener), `focus returns to the Approve button, got "${opener}"`);
      await page.getByRole("button", { name: /^Approve/ }).click();
      await dialog.getByRole("button", { name: "Publish", exact: true }).click();
      await see(page.getByText(/Published|Publishing|Deploying/i).first(), "publishing status");
      for (let i = 0; i < 40 && ctx.github.commitsAfter(before).length === 0; i++) await new Promise((r) => setTimeout(r, 250));
      const commits = ctx.github.commitsAfter(before);
      equal(commits.length, 1, "commits on fake main");
      deepKeys(ctx.github.changedIn(ctx.github.head()), ["docs/e2e-ui-note.md"]);
      includes(ctx.github.fileAtHead("docs/e2e-ui-note.md").toString(), "from the browser test", "file content");
    } finally { await s.close(); }
  });

  t.test("a proposal that touches a blocked file shows 'Blocked' and offers no Approve button", async () => {
    const id = await ctx.seedProposal({ files: [{ path: "netlify.toml", before: "old", after: "# nope\n", baseSha: null }], title: "Blocked edit" });
    const s = await signedIn("superAal2");
    try {
      await open(s.page, `/console/proposals/${id}`);
      await see(s.page.getByRole("heading", { level: 1, name: "Blocked edit" }), "proposal title");
      await see(s.page.getByText(/Blocked/).first(), "Blocked badge");
      equal(await s.page.getByRole("button", { name: /^Approve/ }).count(), 0, "Approve buttons on a blocked proposal");
    } finally { await s.close(); }
  });

  t.test("stale proposal: main moved, Publish says 'Not published: main changed since this proposal.' and nothing is committed", async () => {
    const r = await ctx.propose([{ path: "public/css/app.css", content: "body { margin: 1px; }\n" }], { title: "Stale edit" });
    const id = r.proposalId;
    assert(id, "the fake agent produced a proposal");
    ctx.github.advanceMain({ "public/css/app.css": "body { margin: 9px; }\n" }, "someone else edits app.css");
    const after = ctx.github.head();
    const s = await signedIn("superAal2");
    try {
      const { page } = s;
      await open(page, `/console/proposals/${id}`);
      await page.getByRole("button", { name: /^Approve/ }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Publish", exact: true }).click();
      await see(page.getByText("Not published: main changed since this proposal."), "stale message");
      equal(ctx.github.head(), after, "fake main head unchanged");
    } finally { await s.close(); }
  });

  t.test("proposals list and review pages have no sideways scroll on a phone and desktop", async () => {
    for (const [label, opts] of [["phone", PHONE], ["desktop", DESKTOP]]) {
      const s = await signedIn("superAal2", opts);
      try {
        await open(s.page, "/console/proposals");
        await see(s.page.getByRole("heading", { level: 1, name: "Proposals" }), "Proposals heading");
        await noHorizontalScroll(s.page, `proposals ${label}`);
      } finally { await s.close(); }
    }
  });
}

function deepKeys(obj, expected) {
  const got = Object.keys(obj).sort();
  if (JSON.stringify(got) !== JSON.stringify([...expected].sort())) throw new Error(`commit changed ${JSON.stringify(got)}, expected ${JSON.stringify(expected)}`);
}
