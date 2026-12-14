// Proves, in a real Chromium: the SW pre-caches the shell, the app opens offline,
// the console is never served from cache, and the iOS help shows only on iOS.
import assert from "node:assert/strict";
// createRequire finds a globally installed playwright; in the app repo use
// `npm i -D @playwright/test` and a normal import instead.
import { createRequire } from "node:module";
const { chromium, devices } = createRequire(import.meta.url)("playwright");
import { serve } from "./serve.mjs";

const server = await serve();
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();
try {
  // 1. Android-like phone: install, go offline, reload.
  const android = await browser.newContext({ ...devices["Pixel 7"] });
  const page = await android.newPage();
  await page.goto(base + "/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();                                   // now controlled by the SW
  assert.ok(await page.evaluate(() => !!navigator.serviceWorker.controller));
  const cached = await page.evaluate(async () => (await (await caches.open("shell-v1")).keys()).map((r) => new URL(r.url).pathname));
  console.log("pre-cached:", cached);
  assert.ok(cached.includes("/index.html"));

  await android.setOffline(true);
  await page.reload();
  assert.equal(await page.textContent("h1"), "Sabor Home");
  console.log("offline reload: shell rendered");

  const consoleNav = await page.goto(base + "/console/").then(() => "loaded", () => "failed");
  console.log("offline /console/:", consoleNav);
  assert.equal(consoleNav, "failed");                     // never served from cache
  assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById("ios-help")).display).catch(() => "none"), "none");
  await android.close();

  // 2. iPhone user agent in the browser (not installed): help sheet visible.
  const { defaultBrowserType, ...iphone } = devices["iPhone 15"];
  const ios = await browser.newContext(iphone);
  const p2 = await ios.newPage();
  await p2.goto(base + "/");
  assert.equal(await p2.isVisible("#ios-help"), true);
  assert.equal(await p2.isVisible("#install"), false);
  console.log("iPhone UA, browser mode: Add to Home Screen help visible");
  await ios.close();
  console.log("OK 02-offline-and-install-ui");
} finally {
  await browser.close();
  server.close();
}
