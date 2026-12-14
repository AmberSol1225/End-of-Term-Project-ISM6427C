// Example 2: verify the approve-flow prototype in a phone-sized Chromium.
// HIG Alerts: no default button, Cancel present, Esc cancels. WCAG 2.5.8 + our 44px aim.
// Focus moves into the dialog and returns to the opener; the result is announced via role=status.
// Run: node 02-approve-dialog-check.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const { chromium, devices } = createRequire(import.meta.url)("playwright");

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices["Pixel 7"], reducedMotion: "reduce" });
const page = await ctx.newPage();
await page.goto("file://" + fileURLToPath(new URL("approve-dialog.html", import.meta.url)));

// 1. Open: focus lands on the title, not on Publish; Enter does nothing.
await page.getByRole("button", { name: "Approve…" }).click();
const dialog = page.getByRole("dialog", { name: "Publish 2 file changes to the live app?" });
await dialog.waitFor();
assert.equal(await page.evaluate(() => document.activeElement.id), "c-title");
await page.keyboard.press("Enter");
assert.ok(await dialog.isVisible(), "Enter must not publish when nothing is focused");
console.log("open: focus on title, Enter ignored");

// 2. Targets: each >= 44x44 (aim), >= 24x24 (WCAG floor), gap >= 8px.
const boxes = await dialog.getByRole("button").evaluateAll((bs) => bs.map((b) => b.getBoundingClientRect().toJSON()));
for (const b of boxes) assert.ok(b.width >= 44 && b.height >= 44, JSON.stringify(b));
const gap = boxes[1].left - boxes[0].right;
assert.ok(gap >= 8, `gap ${gap}`);
assert.deepEqual(await dialog.getByRole("button").allTextContents(), ["Cancel", "Publish"]);
console.log(`buttons: ${boxes.map((b) => `${Math.round(b.width)}x${Math.round(b.height)}`).join(", ")}, gap ${Math.round(gap)}px, order Cancel|Publish`);

// 3. Background is inert while open (showModal).
assert.equal(await page.evaluate(() => document.elementFromPoint(30, 30)?.closest("article") === null), true);

// 4. Esc cancels; focus returns to the opener; nothing announced.
await page.keyboard.press("Escape");
await dialog.waitFor({ state: "hidden" });
await page.waitForFunction(() => document.activeElement?.id === "approve", null, { timeout: 5000 }); // set in the close handler
assert.equal(await page.locator("#status").textContent(), "");
console.log("Esc: closed, focus back on Approve…, nothing published");

// 5. Keyboard-only publish: Tab to Publish, Space.
await page.keyboard.press("Enter");          // opener is focused -> opens again
await dialog.waitFor();
await page.keyboard.press("Tab");            // Cancel
await page.keyboard.press("Tab");            // Publish
assert.equal(await page.evaluate(() => document.activeElement.textContent), "Publish");
await page.keyboard.press("Space");
await dialog.waitFor({ state: "hidden" });
// The dialog's "close" event fires in a later task than the hide, and the page writes the
// announcement in that handler, so wait for the announcement itself (reading it right
// after "hidden" raced and failed 5/5 on 2026-12-14).
await page.getByRole("status").filter({ hasText: /^Published · commit abc1234/ }).waitFor({ timeout: 5000 });
assert.equal(await page.evaluate(() => document.activeElement.id), "approve");
console.log("keyboard publish: announced in role=status, focus back on Approve…");

await browser.close();
console.log("OK 02-approve-dialog-check");
