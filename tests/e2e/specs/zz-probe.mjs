export default function (t, ctx) {
  t.test("probe", async () => {
    const session = await ctx.sessionFor("superAal2");
    const s = await ctx.newPage({ session, viewport: { width: 390, height: 844 } });
    const p = s.page;
    const dump = async (n) => { await p.waitForTimeout(1200); console.log("=== " + n + " " + p.url() + "\n" + (await p.evaluate(() => document.body.innerText)).slice(0, 700)); console.log(await p.evaluate(() => [...document.querySelectorAll("a,button,textarea,input,select,[role=dialog],[role=log],h1,h2")].map(e => e.tagName + (e.getAttribute("role")?"["+e.getAttribute("role")+"]":"") + " " + (e.getAttribute("aria-label")||e.innerText||e.name||"").slice(0,50).replace(/\n/g," ")).join("\n"))); };
    await p.goto("/console/"); await dump("console");
    await p.goto("/auth/login.html"); await dump("login-after-session?");
    await s.close();
  });
}
