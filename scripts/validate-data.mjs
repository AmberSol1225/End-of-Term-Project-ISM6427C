// Validates data/restaurants.json (schema: .claude/skills/restaurant-data-curation).
// Exit 1 on any problem. Reads no environment variables.
import { readFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const file = resolve(root, process.argv[2] || "data/restaurants.json");
const errors = [];
const err = (m) => errors.push(m);

const isStr = (v) => typeof v === "string" && v.trim().length > 0;
const isDate = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const COUNTIES = ["Miami-Dade", "Broward", "Palm Beach"];

function checkSources(where, sources) {
  if (!Array.isArray(sources) || sources.length === 0) return err(`${where}: needs at least one source`);
  sources.forEach((s, i) => {
    let ok = false;
    try { ok = /^https?:$/.test(new URL(s?.url).protocol); } catch {}
    if (!ok) err(`${where}.sources[${i}]: url must be http(s)`);
    if (!isDate(s?.checked)) err(`${where}.sources[${i}]: checked must be YYYY-MM-DD`);
  });
}

if (!existsSync(file)) {
  console.error("validate-data: file not found: " + file);
  process.exit(1);
}
let data;
try { data = JSON.parse(readFileSync(file, "utf8")); }
catch (e) { console.error("validate-data: invalid JSON: " + e.message); process.exit(1); }

if (data.version !== 1) err("version must be 1");
if (!isDate(data.updated)) err("updated must be YYYY-MM-DD");
if (!Array.isArray(data.restaurants) || data.restaurants.length === 0) {
  err("restaurants must be a non-empty array");
} else {
  const slugs = new Set();
  data.restaurants.forEach((r, i) => {
    const w = `restaurants[${i}]${r?.slug ? " (" + r.slug + ")" : ""}`;
    if (!isStr(r?.slug) || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(r.slug)) err(`${w}: slug must be lowercase-hyphenated`);
    else if (slugs.has(r.slug)) err(`${w}: duplicate slug`);
    else slugs.add(r.slug);
    for (const k of ["name", "city", "cuisine"]) if (!isStr(r?.[k])) err(`${w}: ${k} required`);
    if (!COUNTIES.includes(r?.county)) err(`${w}: county must be one of ${COUNTIES.join(", ")}`);
    if (r?.website !== undefined) { try { new URL(r.website); } catch { err(`${w}: website not a URL`); } }
    if (r?.lat !== undefined && !(typeof r.lat === "number" && r.lat >= 24 && r.lat <= 28)) err(`${w}: lat out of South Florida range`);
    if (r?.lng !== undefined && !(typeof r.lng === "number" && r.lng >= -82 && r.lng <= -79)) err(`${w}: lng out of South Florida range`);
    checkSources(w, r?.sources);
    if (!Array.isArray(r?.dishes) || r.dishes.length === 0) return err(`${w}: dishes must be a non-empty array`);
    const ranks = new Set();
    r.dishes.forEach((d, j) => {
      const dw = `${w}.dishes[${j}]`;
      if (!isStr(d?.name)) err(`${dw}: name required`);
      if (!Number.isInteger(d?.rank) || d.rank < 1) err(`${dw}: rank must be an integer >= 1`);
      else if (ranks.has(d.rank)) err(`${dw}: duplicate rank ${d.rank}`);
      else ranks.add(d.rank);
      if (d?.nameLang !== undefined && !/^[a-z]{2,3}(-[A-Za-z0-9]+)*$/.test(d.nameLang)) err(`${dw}: nameLang must be a language tag`);
      if (d?.keyIngredients !== undefined && !(Array.isArray(d.keyIngredients) && d.keyIngredients.every(isStr))) err(`${dw}: keyIngredients must be strings`);
      const hasId = d?.idMeal !== null && d?.idMeal !== undefined;
      if (hasId && !/^\d+$/.test(String(d.idMeal))) err(`${dw}: idMeal must be digits or null`);
      if (d?.match !== undefined && d.match !== null) {
        if (typeof d.match !== "number" || d.match < 0 || d.match > 1) err(`${dw}: match must be 0..1`);
        else if (d.match < 0.5 && hasId) err(`${dw}: match < 0.5 requires idMeal null`);
      }
      if (hasId && (d?.match === undefined || d.match === null)) err(`${dw}: idMeal set but match missing`);
      checkSources(dw, d?.sources);
    });
  });
}

if (errors.length) {
  console.error(`validate-data: ${errors.length} problem(s) in ${file}`);
  for (const e of errors) console.error(" - " + e);
  process.exit(1);
}
console.log(`validate-data: OK (${data.restaurants.length} restaurants)`);
