// Search (Wren section 4.2): restaurants from the cached list, recipes from TheMealDB through /api/search.
import { h, debounce } from "../dom.js";
import { getRestaurants, searchMeals, ApiError } from "../api.js";
import { announce, stateBlock, tryAgain, linkButton, skeletonRows } from "../ui.js";
import { restaurantRow } from "./home.js";
import { restaurantMatches } from "./restaurants.js";
import { mealImage } from "./common.js";
import { icon } from "../icons.js";

function recipeRow(m) {
  const chevron = icon("chevronRight");
  chevron.classList.add("list-item-chevron");
  return h("li", {}, h("a", { class: "list-item", href: `/recipe/${encodeURIComponent(m.id)}` },
    h("span", { class: "thumb" }, mealImage(m.image ? `${m.image}/small` : null, { alt: "", width: 56, height: 56 })),
    h("span", { class: "list-item-body" }, h("span", { class: "list-item-title", text: m.name })),
    chevron));
}

export function searchView(ctx) {
  ctx.root.append(h("h1", { class: "page-title", tabindex: "-1", text: "Search" }));
  ctx.setHeading("Search");
  const input = h("input", { class: "input", id: "sq", type: "search", name: "q", autocomplete: "off", enterkeyhint: "search", maxlength: "64", value: ctx.query.get("q") || "" });
  const form = h("form", { class: "field", role: "search", "aria-label": "Search page", on: { submit: (e) => { e.preventDefault(); typing.cancel(); run(true); } } },
    h("label", { class: "field-label", for: "sq", text: "Search for a dish or a restaurant" }), input);
  const restHost = h("section", { class: "stack-sm", "aria-labelledby": "sr-h" }, h("h2", { class: "list-heading", id: "sr-h", text: "Restaurants" }), h("div", { class: "sr-body" }));
  const recHost = h("section", { class: "stack-sm", "aria-labelledby": "sm-h" }, h("h2", { class: "list-heading", id: "sm-h", text: "Recipes from TheMealDB" }), h("div", { class: "sm-body" }));
  const empty = h("div", {});
  ctx.root.append(h("div", { class: "stack-lg" }, form, empty, restHost, recHost,
    h("p", { class: "attribution" }, "Recipe data and imagery: ", h("a", { href: "https://www.themealdb.com/", target: "_blank", rel: "noopener noreferrer", text: "TheMealDB" }), ".")));
  const restBody = restHost.querySelector(".sr-body");
  const recBody = recHost.querySelector(".sm-body");

  let list = null;
  let lastQ = null;
  let recCtl = null;
  let counts = { r: null, m: null };
  const say = debounce(() => {
    if (counts.r === null || counts.m === null) return;
    const n = counts.r + counts.m;
    announce(n === 0 ? "Nothing found" : `${counts.r} restaurant${counts.r === 1 ? "" : "s"} and ${counts.m} recipe${counts.m === 1 ? "" : "s"}`);
  }, 700);

  function reset() {
    empty.replaceChildren(stateBlock({ title: "Search for a dish or a restaurant", body: 'Try "ropa vieja" or "Broward".', iconName: "search" }));
    restHost.hidden = true; recHost.hidden = true;
  }

  async function run(force = false) {
    const q = input.value.trim();
    if (!force && q === lastQ) return; // typing pause after a submit: nothing new to do
    lastQ = q;
    history.replaceState(null, "", q ? `/search?q=${encodeURIComponent(q)}` : "/search");
    if (!q) { reset(); return; }
    empty.replaceChildren(); restHost.hidden = false; recHost.hidden = false;
    counts = { r: null, m: null };

    // restaurants: client side
    try {
      if (!list) list = (await getRestaurants({ signal: ctx.signal })).restaurants || [];
      if (ctx.signal.aborted) return;
      const found = list.filter((r) => restaurantMatches(r, q));
      counts.r = found.length;
      restBody.replaceChildren(found.length ? h("ul", { class: "list", role: "list" }, found.map((r) => restaurantRow(r))) : h("p", { class: "meta", text: "No restaurants match." }));
    } catch (err) {
      if (ctx.signal.aborted) return;
      counts.r = 0;
      restBody.replaceChildren(h("p", { class: "meta", text: "Couldn't load restaurants." }));
    }

    // recipes: server
    if (recCtl) recCtl.abort();
    recCtl = new AbortController();
    const mine = recCtl;
    ctx.signal.addEventListener("abort", () => mine.abort(), { once: true });
    recBody.replaceChildren(skeletonRows(3));
    announce("Searching");
    try {
      const data = await searchMeals(q, { signal: mine.signal });
      const meals = data.meals || [];
      counts.m = meals.length;
      recBody.replaceChildren(meals.length ? h("ul", { class: "list" }, meals.map(recipeRow)) : h("p", { class: "meta", text: "No recipes match." }));
      if (counts.r === 0 && meals.length === 0) {
        empty.replaceChildren(stateBlock({ title: `Nothing found for "${q}"`, body: "Check the spelling, or try a shorter word.", actions: [h("button", { type: "button", class: "btn btn-primary", on: { click: () => { input.value = ""; run(true); input.focus(); } } }, "Clear search")], iconName: "search" }));
        restHost.hidden = true; recHost.hidden = true;
      }
      say();
    } catch (err) {
      if (mine.signal.aborted) return;
      counts.m = 0;
      if (err instanceof ApiError && err.kind === "offline") {
        recBody.replaceChildren(stateBlock({ title: "Recipe search needs a connection", body: "Your saved recipes still work offline.", actions: [linkButton("/saved", "Open Saved", "btn-primary")], iconName: "wifiOff" }));
      } else {
        recBody.replaceChildren(stateBlock({ title: "Couldn't search recipes", body: "TheMealDB isn't responding. Try again in a minute.", actions: [tryAgain(() => run(true))], live: true }));
      }
    }
  }

  const typing = debounce(() => { if (input.value.trim().length >= 2) run(); else if (!input.value.trim()) run(); }, 500);
  input.addEventListener("input", typing);
  if (input.value.trim()) run(); else reset();
  return () => { typing.cancel(); say.cancel(); if (recCtl) recCtl.abort(); };
}
