export default function (t, ctx) {
  t.test("probe", async () => {
    ctx.claude.presets.set("ui", { title: "Add a dish to Example Cafe", summary: "Adds a line to the docs.", changes: [{ path: "docs/e2e-note.md", action: "create", content: "# Note\n\nhello\n" }] });
    const session = await ctx.sessionFor("superAal2");
    const s = await ctx.newPage({ session, viewport: { width: 390, height: 844 } });
    const p = s.page;
    const dump = async (n) => { await p.waitForTimeout(1500); console.log("=== " + n + " " + p.url() + "\n" + (await p.evaluate(() => document.querySelector("main").innerText)).slice(0, 900)); console.log(await p.evaluate(() => [...document.querySelectorAll("main a,main button,[role=dialog] *,main h1,main h2,main h3")].map(e => e.tagName + " " + (e.getAttribute("aria-label")||e.innerText||"").slice(0,50).replace(/\n/g," ")).join("\n"))); };
    await p.goto("/console/agents/orchestrator"); await p.waitForTimeout(800);
    await p.getByRole("radio", { name: "Change" }).check({force:true});
    await p.getByRole("textbox").fill("[[propose:@ui]]"); await p.getByRole("button",{name:"Send"}).click(); await dump("after send");
    await p.getByRole("link", { name: /Review changes/ }).click(); await dump("review");
    await p.getByRole("button", { name: /Approve/ }).click(); await dump("dialog");
    await p.getByRole("button", { name: "Publish", exact: true }).click(); await dump("published");
    await s.close();
  });
}
