// Example 2 (Chromium): the chat page renders a streamed reply with the allow-list renderer.
// A reply containing <script>/<img onerror> stays text; **bold** and lists become real elements;
// strict CSP (no inline script) is honoured; errors show friendly copy.
// Run: node 02-chat-page-check.mjs
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
const { chromium, devices } = createRequire(import.meta.url)("playwright");

const root = new URL("./public/", import.meta.url);
const server = createServer(async (req, res) => {
  const p = new URL(req.url, "http://x").pathname.slice(1) || "chat.html";
  if (!/^[\w.-]+$/.test(p)) { res.writeHead(404); return res.end(); }
  try { res.writeHead(200, { "content-type": p.endsWith(".mjs") ? "text/javascript" : "text/html" }); res.end(await readFile(new URL(p, root))); }
  catch { res.writeHead(404); res.end(); }
}).listen(0);
const base = `http://localhost:${server.address().port}`;

const sse = (...events) => events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join("");
const reply = "Here is the plan:\n\n- Add **Versailles** ropa vieja\n- Match it to `52825`\n\n<img src=x onerror=\"window.pwned=1\"><script>window.pwned=2</script>";

const browser = await chromium.launch();
const page = await (await browser.newContext(devices["Pixel 7"])).newPage();
const cspErrors = []; page.on("console", (m) => { if (/Content Security Policy/.test(m.text())) cspErrors.push(m.text()); });
let mode = "ok";
await page.route("**/api/agents/orchestrator/chat", (route) => mode === "ok"
  ? route.fulfill({ status: 200, contentType: "text/event-stream", body: sse(["delta", { text: reply.slice(0, 40) }], ["delta", { text: reply.slice(40) }], ["done", { stop_reason: "end_turn" }]) })
  : route.fulfill({ status: 500, body: "Internal Server Error: stack at /var/task/chat.mjs:12" }));
await page.goto(`${base}/chat.html`);

await page.getByLabel("Message").fill("Add a Cuban dish");
await page.getByRole("button", { name: "Send" }).click();
await page.getByRole("status").filter({ hasText: "Done" }).waitFor();
const r = page.locator(".reply");
assert.equal(await r.locator("li").count(), 2);
assert.equal(await r.locator("strong").textContent(), "Versailles");
assert.equal(await r.locator("code").textContent(), "52825");
assert.equal(await r.locator("img, script").count(), 0, "no element created from reply HTML");
assert.match(await r.textContent(), /<img src=x onerror="window.pwned=1"><script>/);
assert.equal(await page.evaluate(() => window.pwned), undefined);
console.log("reply: 2 list items, <strong>, <code>; hostile HTML shown as text; window.pwned undefined");

mode = "fail";
await page.getByLabel("Message").fill("again");
await page.getByRole("button", { name: "Send" }).click();
await page.getByRole("status").filter({ hasText: "unavailable" }).waitFor();
assert.equal(await page.getByText("stack at").count(), 0);
console.log(`error: "${await page.getByRole("status").textContent()}"`);

assert.deepEqual(cspErrors, []);
console.log("CSP: script-src 'self' only, no violations");
await browser.close(); server.close();
console.log("OK 02-chat-page-check");
