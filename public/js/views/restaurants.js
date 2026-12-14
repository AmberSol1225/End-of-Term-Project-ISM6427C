// Restaurants list (Wren section 4.1) and the shared list drawing used by Search.
import { h, fold, debounce } from "../dom.js";
import { getRestaurants, ApiError } from "../api.js";
import { announce, stateBlock, tryAgain, linkButton, skeletonRows, slowNotice } from "../ui.js";
import { restaurantRow } from "./home.js";

export const restaurantMatches = (r, q) => fold([r.name, r.cuisine, r.city, r.neighborhood, r.county].filter(Boolean).join(" ")).includes(fold(q));
const KM_TO_MI = 0.621371;
const miles = (km) => `About ${Math.max(1, Math.round(km * KM_TO_MI))} mi`;

/** Group by county when the API sends one, otherwise one flat list. Keeps the API's order. */
function groups(list) {
  const map = new Map();
  for (const r of list) {
    const key = r.county || "";
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(r);
  }
  return [...map.entries()];
}

export function restaurantsView(ctx) {
  ctx.root.append(h("h1", { class: "page-title", tabindex: "-1", text: "Restaurants" }));
  ctx.setHeading("Restaurants");
  let all = [];
  let nearby = false;
  const input = h("input", { class: "input", id: "rq", type: "search", name: "q", autocomplete: "off", placeholder: "Name, cuisine or city", enterkeyhint: "search" });
  const clear = h("button", { type: "button", class: "btn btn-secondary btn-sm", hidden: "", on: { click: () => { input.value = ""; paint(); input.focus(); } } }, "Clear search");
  const field = h("div", { class: "field" }, h("label", { class: "field-label", for: "rq", text: "Search restaurants" }), h("div", { class: "cluster" }, input, clear));
  const sortHost = h("div", { class: "stack-sm sort-host" });
  const results = h("div", { class: "stack-lg", id: "rlist" });
  ctx.root.append(h("div", { class: "stack" }, field, sortHost, results));

  const countAnnounce = debounce((n) => announce(n === 0 ? "No restaurants match" : `${n} restaurant${n === 1 ? "" : "s"}`), 700);

  function paint() {
    const q = input.value.trim();
    clear.hidden = !q;
    const shown = q ? all.filter((r) => restaurantMatches(r, q)) : all;
    if (q) countAnnounce(shown.length);
    if (!all.length) return;
    if (!shown.length) {
      results.replaceChildren(stateBlock({ title: `No restaurants match "${q}"`, body: "Try a city or a cuisine, like Cuban or Miami.", actions: [h("button", { type: "button", class: "btn btn-primary", on: { click: () => { input.value = ""; paint(); input.focus(); } } }, "Clear search")], iconName: "search" }));
      return;
    }
    if (nearby) {
      results.replaceChildren(h("section", { "aria-labelledby": "near-h", class: "stack-sm" },
        h("h2", { class: "list-heading", id: "near-h", text: "Nearest first" }),
        h("p", { class: "caption", text: "Distances are rough. They come from an estimate of your area." }),
        h("ul", { class: "list", role: "list" }, shown.map((r) => restaurantRow(r, typeof r.distanceKm === "number" ? miles(r.distanceKm) : "")))));
      return;
    }
    results.replaceChildren(...groups(shown).map(([county, items], i) => {
      const hid = `grp-${i}`;
      const ul = h("ul", { class: "list", role: "list" }, items.map((r) => restaurantRow(r, nearby && typeof r.distanceKm === "number" ? miles(r.distanceKm) : "")));
      return county
        ? h("section", { "aria-labelledby": hid, class: "stack-sm" }, h("h2", { class: "list-heading", id: hid, text: county }), ul)
        : ul;
    }));
  }
  input.addEventListener("input", paint);

  // Sort by distance: opt-in, explained first. The server estimates the area from the internet address and sends nothing back to store.
  function sortUi() {
    const btn = h("button", { type: "button", class: "btn btn-secondary btn-sm", "aria-expanded": "false", "aria-controls": "sort-explain", text: "Sort by distance" });
    const panel = h("div", { id: "sort-explain", class: "alert alert-info", hidden: "" },
      h("div", { class: "stack-sm" },
        h("p", { text: "We estimate where you are from your internet address, only to sort this list. We don't save it." }),
        h("div", { class: "cluster" },
          h("button", { type: "button", class: "btn btn-primary btn-sm", on: { click: async () => {
            panel.hidden = true; btn.setAttribute("aria-expanded", "false"); btn.focus();
            try {
              const data = await getRestaurants({ nearby: true, signal: ctx.signal });
              if (ctx.signal.aborted) return;
              if (data.sortedBy === "nearby") { all = data.restaurants; nearby = true; paint(); announce("Sorted by distance."); }
              else announce("We couldn't tell where you are. The list stays in county order.");
            } catch { announce("Couldn't sort by distance. The list stays as it is."); }
          } } }, "Sort the list"),
          h("button", { type: "button", class: "btn btn-ghost btn-sm", on: { click: () => { panel.hidden = true; btn.setAttribute("aria-expanded", "false"); btn.focus(); } } }, "Not now"),
        ),
      ),
    );
    btn.addEventListener("click", () => { panel.hidden = !panel.hidden; btn.setAttribute("aria-expanded", String(!panel.hidden)); });
    sortHost.replaceChildren(btn, panel);
  }

  const load = () => {
    results.replaceChildren(skeletonRows(8));
    announce("Loading restaurants");
    const stop = slowNotice(results, ctx.signal);
    getRestaurants({ signal: ctx.signal }).then((data) => {
      stop();
      if (ctx.signal.aborted) return;
      all = data.restaurants || [];
      if (!all.length) { results.replaceChildren(stateBlock({ title: "No restaurants yet", body: "Check back soon. We're adding more.", iconName: "utensils" })); return; }
      sortUi();
      const q = ctx.query.get("q");
      if (q) input.value = q;
      paint();
      ctx.focusHeading();
    }).catch((err) => {
      stop();
      if (ctx.signal.aborted) return;
      if (err instanceof ApiError && err.kind === "offline") {
        results.replaceChildren(stateBlock({ title: "You're offline", body: "Open the app once with a connection to see restaurants. Saved recipes still work.", actions: [linkButton("/saved", "Open Saved", "btn-primary")], iconName: "wifiOff" }));
      } else {
        results.replaceChildren(stateBlock({ title: "Couldn't load restaurants", body: "Check your connection and try again.", actions: [tryAgain(load)], live: true }));
      }
    });
  };
  load();
  return () => countAnnounce.cancel();
}
