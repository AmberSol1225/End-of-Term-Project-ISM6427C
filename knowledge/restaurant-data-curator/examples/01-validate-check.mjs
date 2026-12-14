// Proves the validator accepts good data and catches each kind of bad data.
// Run: node 01-validate-check.mjs
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { validate } from "./validate-restaurants.mjs";

const load = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url), "utf8"));
const good = load("./sample-restaurants.json");
const areas = load("./fixtures/list-areas.json").meals;

assert.deepEqual(validate(good, { areas }), [], "sample data should be valid");
console.log("sample-restaurants.json: valid");

// Each mutation breaks one rule; the validator must report it.
const cases = [
  ["dish with no source", (d) => { d.restaurants[0].dishes[0].sources = []; }, /no source, no entry/],
  ["yelp as a source", (d) => { d.restaurants[0].sources[0].url = "https://www.yelp.com/biz/x"; }, /yelp\.com is not an allowed source/],
  ["http source", (d) => { d.restaurants[0].website = "http://example.com"; }, /must use https/],
  ["low match but idMeal kept", (d) => { d.restaurants[1].dishes[0].idMeal = "52937"; }, /must be null/],
  ["rank gap", (d) => { d.restaurants[0].dishes[2].rank = 5; }, /ranks must be 1\.\.3/],
  ["duplicate slug", (d) => { d.restaurants[1].slug = d.restaurants[0].slug; }, /duplicate slug/],
  ["area not in TheMealDB", (d) => { d.restaurants[1].area = "Miami"; }, /not in TheMealDB's area list/],
  ["positive longitude", (d) => { d.restaurants[0].lng = 80.21; }, /outside South Florida/],
  ["county outside scope", (d) => { d.restaurants[0].county = "Orange"; }, /must be one of/],
  ["unknown key (closed object)", (d) => { d.restaurants[0].rating = 4.5; }, /unknown key "rating"/],
  ["stale source", (d) => { d.restaurants[0].sources[0].checked = "2026-08-01"; }, /older than 92 days/],
  ["source checked in the future", (d) => { d.restaurants[0].sources[0].checked = "2027-01-01"; }, /after the file's "updated"/],
  ["bad nameLang", (d) => { d.restaurants[1].dishes[0].nameLang = "Spanish"; }, /BCP 47/],
  ["missing required key", (d) => { delete d.restaurants[0].dishes[0].type; }, /missing required key "type"/],
];
for (const [label, mutate, expected] of cases) {
  const doc = structuredClone(good);
  mutate(doc);
  const errs = validate(doc, { areas });
  assert.ok(errs.some((e) => expected.test(e)), `${label}: expected ${expected}, got ${JSON.stringify(errs)}`);
  console.log(`caught: ${label} -> ${errs.find((e) => expected.test(e))}`);
}
console.log(`OK 01-validate-check (${cases.length} bad cases caught)`);
