// Checks a manifest against the Chromium installability members listed on MDN:
// https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

export function checkManifest(m, fileExists = () => true) {
  const errors = [];
  if (!m.name && !m.short_name) errors.push("name or short_name is required");
  if (!m.start_url) errors.push("start_url is required");
  if (!m.display && !m.display_override) errors.push("display and/or display_override is required");
  if (m.prefer_related_applications === true) errors.push("prefer_related_applications must be false or absent");
  const sizes = (m.icons ?? []).flatMap((i) => (i.sizes ?? "").split(" "));
  for (const s of ["192x192", "512x512"]) if (!sizes.includes(s)) errors.push(`icons needs ${s}`);
  for (const i of m.icons ?? []) if (!fileExists(i.src)) errors.push(`missing icon file ${i.src}`);
  if (!m.id) errors.push("id is recommended (warning)");
  if (m.display && !["standalone", "fullscreen", "minimal-ui", "browser"].includes(m.display)) errors.push("unknown display");
  return errors;
}

const site = new URL("./site/", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("manifest.webmanifest", site), "utf8"));
const errs = checkManifest(manifest, (src) => existsSync(new URL("." + src, site)));
console.log(errs.length ? errs : "manifest OK");
assert.deepEqual(errs, []);

// A bad manifest is caught:
const bad = checkManifest({ short_name: "X", icons: [{ src: "/a.png", sizes: "192x192" }], prefer_related_applications: true });
console.log("bad manifest ->", bad);
assert.equal(bad.length, 5);
console.log("OK 01-manifest-check");
