// Dependency-free validator for data/restaurants.json (schema in
// .claude/skills/restaurant-data-curation/SKILL.md). It applies the JSON Schema
// ideas from docs/02-json-schema-rules.md by hand: required keys, closed objects
// (additionalProperties: false), enums, patterns, numeric ranges and uniqueness.
// It also checks the curation rules that JSON Schema can't express (match < 0.5
// means idMeal null, ranks 1..n, sources not stale, no scraped review sites).
//
// Usage: node validate-restaurants.mjs <restaurants.json> [list-areas.json]
// Exit 0 = valid, 1 = problems (printed one per line).

import { readFileSync } from "node:fs";

const COUNTIES = ["Miami-Dade", "Broward", "Palm Beach"];
// Rough box around the three counties (lat 25.1–27.0, lng −80.9 to −79.9).
const BOX = { latMin: 25.1, latMax: 27.0, lngMin: -80.9, lngMax: -79.9 };
const MEAL_TYPES = ["Beef", "Chicken", "Pork", "Seafood", "Lamb", "Goat", "Vegetarian", "Vegan", "Dessert", "Side", "Breakfast", "Pasta", "Starter", "Miscellaneous"];
// Rule 2 of the skill: never take dishes from sites whose terms forbid scraping.
const BANNED_SOURCE_HOSTS = /(^|\.)(yelp\.com|tripadvisor\.com|doordash\.com|ubereats\.com|grubhub\.com|google\.com|goo\.gl)$/i;
const MAX_SOURCE_AGE_DAYS = 92; // rule 7: re-check every 3 months

const RESTAURANT_KEYS = ["slug", "name", "city", "county", "cuisine", "area", "website", "lat", "lng", "sources", "dishes"];
const RESTAURANT_REQUIRED = ["slug", "name", "city", "county", "cuisine", "website", "lat", "lng", "sources", "dishes"];
const DISH_KEYS = ["name", "nameLang", "rank", "type", "keyIngredients", "idMeal", "match", "sources"];
const DISH_REQUIRED = ["name", "rank", "type", "keyIngredients", "idMeal", "match", "sources"];

const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const days = (a, b) => (Date.parse(a) - Date.parse(b)) / 86400000;

export function validate(doc, { areas = null } = {}) {
  const errs = [];
  const err = (path, msg) => errs.push(`${path}: ${msg}`);

  const closed = (obj, allowed, required, path) => {
    if (obj === null || typeof obj !== "object" || Array.isArray(obj)) return err(path, "must be an object"), false;
    for (const k of Object.keys(obj)) if (!allowed.includes(k)) err(path, `unknown key "${k}" (objects are closed)`);
    for (const k of required) if (!(k in obj)) err(path, `missing required key "${k}"`);
    return true;
  };
  const nonEmptyString = (v, path) => (typeof v === "string" && v.trim() !== "") || err(path, "must be a non-empty string");
  const httpsUrl = (v, path) => {
    let u;
    try { u = new URL(v); } catch { return err(path, `not a URL: ${JSON.stringify(v)}`); }
    if (u.protocol !== "https:") err(path, "must use https");
    if (BANNED_SOURCE_HOSTS.test(u.hostname)) err(path, `${u.hostname} is not an allowed source (its terms forbid scraping)`);
  };
  const sources = (list, path, updated) => {
    if (!Array.isArray(list) || list.length === 0) return err(path, "needs at least one source (no source, no entry)");
    list.forEach((s, i) => {
      const p = `${path}[${i}]`;
      if (!closed(s, ["url", "checked"], ["url", "checked"], p)) return;
      httpsUrl(s.url, `${p}.url`);
      if (!isoDate.test(s.checked) || Number.isNaN(Date.parse(s.checked))) return err(`${p}.checked`, "must be a YYYY-MM-DD date");
      if (isoDate.test(updated)) {
        if (days(s.checked, updated) > 0) err(`${p}.checked`, `is after the file's "updated" date ${updated}`);
        if (days(updated, s.checked) > MAX_SOURCE_AGE_DAYS) err(`${p}.checked`, `older than ${MAX_SOURCE_AGE_DAYS} days; re-check the source`);
      }
    });
  };

  if (!closed(doc, ["version", "updated", "restaurants", "_note"], ["version", "updated", "restaurants"], "$")) return errs;
  if (doc.version !== 1) err("$.version", "must be 1");
  if (!isoDate.test(doc.updated)) err("$.updated", "must be a YYYY-MM-DD date");
  if (!Array.isArray(doc.restaurants) || doc.restaurants.length === 0) return err("$.restaurants", "must be a non-empty array"), errs;

  const areaNames = areas ? new Set(areas.map((a) => a.strArea)) : null;
  const slugs = new Set();

  doc.restaurants.forEach((r, ri) => {
    const rp = `$.restaurants[${ri}]`;
    if (!closed(r, RESTAURANT_KEYS, RESTAURANT_REQUIRED, rp)) return;
    if (typeof r.slug !== "string" || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(r.slug)) err(`${rp}.slug`, "must be lower-case kebab-case");
    else if (slugs.has(r.slug)) err(`${rp}.slug`, `duplicate slug "${r.slug}"`);
    else slugs.add(r.slug);
    for (const k of ["name", "city", "cuisine"]) nonEmptyString(r[k], `${rp}.${k}`);
    if (!COUNTIES.includes(r.county)) err(`${rp}.county`, `must be one of ${COUNTIES.join(", ")}`);
    httpsUrl(r.website, `${rp}.website`);
    if (typeof r.lat !== "number" || r.lat < BOX.latMin || r.lat > BOX.latMax) err(`${rp}.lat`, "outside South Florida");
    if (typeof r.lng !== "number" || r.lng < BOX.lngMin || r.lng > BOX.lngMax) err(`${rp}.lng`, "outside South Florida (longitude must be negative)");
    if ("area" in r && r.area !== null) {
      if (typeof r.area !== "string") err(`${rp}.area`, "must be a string or null");
      else if (areaNames && !areaNames.has(r.area)) err(`${rp}.area`, `"${r.area}" is not in TheMealDB's area list (rule 4: never assume an area exists)`);
    }
    sources(r.sources, `${rp}.sources`, doc.updated);

    if (!Array.isArray(r.dishes) || r.dishes.length === 0) return err(`${rp}.dishes`, "needs at least one dish");
    if (r.dishes.length > 5) err(`${rp}.dishes`, "keep 3–5 signature dishes");
    const ranks = [];
    const names = new Set();
    r.dishes.forEach((d, di) => {
      const dp = `${rp}.dishes[${di}]`;
      if (!closed(d, DISH_KEYS, DISH_REQUIRED, dp)) return;
      nonEmptyString(d.name, `${dp}.name`);
      const key = String(d.name).toLowerCase();
      if (names.has(key)) err(`${dp}.name`, "duplicate dish in this restaurant");
      names.add(key);
      if ("nameLang" in d && !/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(d.nameLang)) err(`${dp}.nameLang`, "must be a BCP 47 tag such as es or ht");
      if (!Number.isInteger(d.rank) || d.rank < 1) err(`${dp}.rank`, "must be an integer ≥ 1");
      ranks.push(d.rank);
      if (!MEAL_TYPES.includes(d.type)) err(`${dp}.type`, `unknown type "${d.type}"`);
      if (!Array.isArray(d.keyIngredients) || d.keyIngredients.length < 2 || d.keyIngredients.some((x) => typeof x !== "string" || x !== x.toLowerCase()))
        err(`${dp}.keyIngredients`, "needs 2+ lower-case ingredient strings");
      if (typeof d.match !== "number" || d.match < 0 || d.match > 1) err(`${dp}.match`, "must be a number from 0 to 1");
      if (d.idMeal !== null && !(typeof d.idMeal === "string" && /^\d{5}$/.test(d.idMeal))) err(`${dp}.idMeal`, "must be a 5-digit string or null");
      if (typeof d.match === "number" && d.match < 0.5 && d.idMeal !== null) err(`${dp}.idMeal`, `match ${d.match} < 0.5, so idMeal must be null ("No home recipe yet")`);
      if (typeof d.match === "number" && d.match >= 0.5 && d.idMeal === null) err(`${dp}.idMeal`, `match ${d.match} ≥ 0.5 but no idMeal`);
      sources(d.sources, `${dp}.sources`, doc.updated);
    });
    const sorted = [...ranks].sort((a, b) => a - b);
    if (!sorted.every((x, i) => x === i + 1)) err(`${rp}.dishes`, `ranks must be 1..${ranks.length} with no gaps or repeats (got ${ranks.join(",")})`);
  });
  return errs;
}

// CLI
if (import.meta.url === `file://${process.argv[1]}`) {
  const [file, areasFile] = process.argv.slice(2);
  if (!file) { console.error("usage: node validate-restaurants.mjs <restaurants.json> [list-areas.json]"); process.exit(2); }
  let doc;
  try { doc = JSON.parse(readFileSync(file, "utf8")); }
  catch (e) { console.error(`${file}: not valid JSON (${e.message})`); process.exit(1); }
  const areas = areasFile ? JSON.parse(readFileSync(areasFile, "utf8")).meals : null;
  const errs = validate(doc, { areas });
  for (const e of errs) console.log(e);
  console.log(errs.length ? `${errs.length} problem(s) in ${file}` : `${file}: valid (${doc.restaurants.length} restaurants)`);
  process.exit(errs.length ? 1 : 0);
}
