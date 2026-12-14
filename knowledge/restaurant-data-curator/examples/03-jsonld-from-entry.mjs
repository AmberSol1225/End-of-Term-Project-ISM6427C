// Turns one data/restaurants.json entry into schema.org JSON-LD
// (Restaurant > hasMenu > Menu > hasMenuSection > MenuSection > hasMenuItem > MenuItem),
// following the shape of the official examples at https://schema.org/MenuItem.
// Useful for a restaurant page's <script type="application/ld+json">. We describe
// only what we sourced: no prices, ratings or opening hours we did not check.
// Run: node 03-jsonld-from-entry.mjs
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

export function toJsonLd(r) {
  // MenuItem has no inLanguage property (only menuAddOn, nutrition, offers,
  // suitableForDiet plus Thing's). The page sets lang="es" on the visible name instead.
  const items = [...r.dishes].sort((a, b) => a.rank - b.rank).map((d) => ({ "@type": "MenuItem", name: d.name }));
  return {
    "@context": "https://schema.org",
    "@type": "Restaurant",
    name: r.name,
    url: r.website,
    servesCuisine: [r.cuisine],
    address: { "@type": "PostalAddress", addressLocality: r.city, addressRegion: "FL", addressCountry: "US" },
    geo: { "@type": "GeoCoordinates", latitude: r.lat, longitude: r.lng },
    hasMenu: {
      "@type": "Menu",
      hasMenuSection: { "@type": "MenuSection", name: "Signature dishes", hasMenuItem: items },
    },
  };
}

// Safe to embed inside <script>: JSON.stringify does not escape "<", so a dish
// name containing "</script>" would end the tag early. Escape < > & as < etc.
export function jsonLdScript(obj) {
  const json = JSON.stringify(obj).replace(/[<>&]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
  return `<script type="application/ld+json">${json}</script>`;
}

const data = JSON.parse(readFileSync(new URL("./sample-restaurants.json", import.meta.url), "utf8"));
const ld = toJsonLd(data.restaurants[1]);
console.log(JSON.stringify(ld, null, 2));

assert.equal(ld["@type"], "Restaurant");
assert.deepEqual(ld.servesCuisine, ["Cuban"]);
assert.equal(ld.hasMenu.hasMenuSection.hasMenuItem[0].name, "Ropa Vieja");
assert.ok(!("inLanguage" in ld.hasMenu.hasMenuSection.hasMenuItem[0]), "inLanguage is not a MenuItem property");
assert.ok(ld.geo.longitude < 0);
assert.ok(!("aggregateRating" in ld) && !("priceRange" in ld), "never invent ratings or prices");

const hostile = toJsonLd({ ...data.restaurants[1], name: 'Bad</script><script>alert(1)</script>' });
const tag = jsonLdScript(hostile);
assert.equal(tag.indexOf("</script>"), tag.length - "</script>".length, "only the closing tag may contain </script>");
assert.deepEqual(JSON.parse(tag.slice(tag.indexOf(">") + 1, -"</script>".length)), hostile, "escaped JSON still parses to the same object");
console.log("hostile name stays inside the script tag");
console.log("OK 03-jsonld-from-entry");
