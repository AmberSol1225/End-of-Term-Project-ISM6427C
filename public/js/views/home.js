// Home: Today's pick, the next few days, a way into the restaurant list (Wren section 3).
import { h, formatDay } from "../dom.js";
import { icon } from "../icons.js";
import { getToday, getRestaurants, ApiError } from "../api.js";
import { announce, stateBlock, tryAgain, linkButton, skeletonRows, slowNotice, toast } from "../ui.js";
import { HOME_TITLE } from "../constants.js";
import { matchBadge, completenessChip, nameEl, mealImage, saveButton, saveMeal } from "./common.js";

const recipeHref = (p) => `/recipe/${encodeURIComponent(p.meal.id)}?r=${encodeURIComponent(p.restaurant.slug)}&dish=${encodeURIComponent(p.dish.rank)}`;
const offlineNote = (err) => err instanceof ApiError && err.kind === "offline";

function heroSkeleton() {
  return h("div", { class: "hero hero-skeleton", "aria-hidden": "true" }, h("div", { class: "hero-media skeleton-media" }));
}

function heroCard(pick, date) {
  const meal = { id: pick.meal.id, imageMedium: pick.meal.image };
  const reasons = (pick.reasons || []).map((r) => h("li", { text: r }));
  const comp = completenessChip(pick.scores && pick.scores.completeness);
  return h("div", { class: "stack" },
    h("article", { class: "hero" },
      h("div", { class: "hero-media" }, mealImage(pick.meal.image, { alt: pick.meal.name, width: 350, height: 350, eager: true })),
      h("div", { class: "hero-body" },
        h("p", { class: "hero-eyebrow" }, "Today's pick · ", h("time", { datetime: date, "aria-label": formatDay(date, true), text: formatDay(date) })),
        nameEl("h3", "hero-title", pick.dish.name, pick.dish.nameLang),
        h("p", { class: "hero-sub", text: `Home-cook version inspired by the dish at ${pick.restaurant.name}` }),
        h("p", { class: "hero-sub", text: `Recipe: ${pick.meal.name}` }),
        h("div", { class: "cluster" },
          pick.scores && pick.scores.match ? h("span", { class: "chip", text: pick.scores.match.label }) : null,
          comp && comp.cloneNode(true),
        ),
        h("div", { class: "cluster hero-actions" },
          h("a", { class: "btn btn-primary card-link", href: recipeHref(pick) }, "Cook this", h("span", { class: "visually-hidden", text: `: ${pick.meal.name}` })),
          saveButton(() => meal, { cls: "btn btn-secondary hero-save" }),
        ),
      ),
    ),
    h("details", { class: "disclosure" },
      h("summary", { text: "Why this one" }),
      h("div", { class: "disclosure-body" }, h("ul", { class: "plain-list" }, reasons)),
    ),
    h("p", { class: "caption" },
      "We pick one signature dish a day from those with a home recipe. Dishes our team ranks higher and closer matches come up more often. It isn't based on popularity, because TheMealDB doesn't have any. ",
      h("a", { class: "link", href: "/how-it-works#picks", text: "How picks work" }), ".",
    ),
  );
}

function dayCard(item) {
  const p = item.pick;
  return h("li", { class: "card card--compact" },
    h("div", { class: "card-media" }, mealImage(p.meal.image, { alt: "", width: 350, height: 219 })),
    h("div", { class: "card-body" },
      h("p", { class: "eyebrow" }, h("time", { datetime: item.date, "aria-label": formatDay(item.date, true), text: formatDay(item.date) })),
      h("h3", { class: "card-title", lang: p.dish.nameLang && p.dish.nameLang !== "en" ? p.dish.nameLang : null }, h("a", { class: "card-link", href: recipeHref(p), text: p.dish.name })),
      h("p", { class: "card-meta", text: p.restaurant.name }),
      h("div", { class: "cluster" }, p.scores && p.scores.match ? matchBadge(p.scores.match.label) : null),
    ),
  );
}

function daysSection(items) {
  const list = h("ul", { class: "scroller days-list" }, items.map(dayCard));
  const scroller = h("div", { class: "days-scroller", role: "region", "aria-label": "Next few days, scrolling list", tabindex: "0" }, list);
  const step = (dir) => scroller.scrollBy({ left: dir * Math.max(240, scroller.clientWidth * 0.8), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  const bulk = h("button", { type: "button", class: "btn btn-secondary", on: { click: async () => {
    bulk.disabled = true;
    let ok = 0;
    for (const it of items) { const r = await saveMeal({ id: it.pick.meal.id, imageMedium: it.pick.meal.image }); if (r.ok) ok += 1; }
    bulk.disabled = false;
    toast({ message: ok === items.length ? `${ok} recipes saved for offline.` : `Saved ${ok} of ${items.length}. Not enough space for the rest.` });
  } } }, `Save all ${items.length} for offline`);
  return h("section", { class: "section stack", "aria-labelledby": "days-h" },
    h("div", { class: "section-head" },
      h("h2", { class: "section-title", id: "days-h", text: "Next few days" }),
      h("div", { class: "cluster days-nav" },
        h("button", { type: "button", class: "btn btn-secondary btn-icon", "aria-label": "Previous days", on: { click: () => step(-1) } }, icon("chevronLeft")),
        h("button", { type: "button", class: "btn btn-secondary btn-icon", "aria-label": "Later days", on: { click: () => step(1) } }, icon("chevronRight")),
      ),
    ),
    scroller,
    bulk,
  );
}

export function restaurantRow(r, distance = "") {
  const meta = [r.cuisine, r.city, distance].filter(Boolean).join(" · ");
  return h("li", {}, h("a", { class: "list-item", href: `/restaurants/${encodeURIComponent(r.slug)}` },
    h("span", { class: "list-item-body" }, h("span", { class: "list-item-title", text: r.name }), h("span", { class: "list-item-meta", text: meta })),
    icon("chevronRight").cloneNode(true) && (() => { const i = icon("chevronRight"); i.classList.add("list-item-chevron"); return i; })(),
  ));
}

export function homeView(ctx) {
  ctx.root.append(
    h("h1", { class: "page-title", tabindex: "-1", text: "Cook a South Florida favorite" }),
    h("div", { id: "install-card-slot" }),
  );
  document.title = HOME_TITLE;
  const pickHost = h("section", { class: "section stack", "aria-labelledby": "pick-h" }, h("h2", { class: "section-title", id: "pick-h", text: "Today's pick" }));
  const daysHost = h("div", {});
  const restHost = h("section", { class: "section stack", "aria-labelledby": "rest-h" }, h("h2", { class: "section-title", id: "rest-h", text: "Pick a South Florida restaurant" }));
  ctx.root.append(pickHost, daysHost, restHost);
  const stopInstall = mountInstallCard(ctx.root.querySelector("#install-card-slot"));

  // ---- pick + days ----
  const loadPick = () => {
    pickHost.querySelectorAll(".pick-body").forEach((n) => n.remove());
    daysHost.replaceChildren();
    const body = h("div", { class: "pick-body" }, heroSkeleton());
    pickHost.append(body);
    announce("Loading today's pick and restaurants");
    const stop = slowNotice(body, ctx.signal);
    getToday(6, { signal: ctx.signal }).then((data) => {
      stop();
      if (ctx.signal.aborted) return;
      if (!data.pick) {
        body.replaceChildren(stateBlock({ title: "No pick today", body: "We're still matching dishes to recipes. Browse the restaurants instead.", actions: [linkButton("/restaurants", "See restaurants", "btn-primary")], iconName: "utensils", level: 3 }));
        return;
      }
      body.replaceChildren(heroCard(data.pick, data.date));
      const next = (data.upcoming || []).filter((u) => u.pick).slice(0, 5);
      if (next.length) daysHost.replaceChildren(daysSection(next));
    }).catch((err) => {
      stop();
      if (ctx.signal.aborted) return;
      body.replaceChildren(stateBlock({
        title: "Couldn't load today's pick",
        body: offlineNote(err) ? "You're offline. Your other sections still work." : "Your other sections still work.",
        actions: [tryAgain(loadPick)], live: true, level: 3,
      }));
    });
  };
  loadPick();

  // ---- restaurants ----
  const loadRest = () => {
    restHost.querySelectorAll(".rest-body").forEach((n) => n.remove());
    const body = h("div", { class: "rest-body" }, skeletonRows(4));
    restHost.append(body);
    getRestaurants({ signal: ctx.signal }).then((data) => {
      if (ctx.signal.aborted) return;
      const list = data.restaurants || [];
      if (!list.length) { body.replaceChildren(stateBlock({ title: "No restaurants yet", body: "Check back soon. We're adding more.", iconName: "utensils", level: 3 })); return; }
      body.replaceChildren(
        h("ul", { class: "list", role: "list" }, list.slice(0, 6).map((r) => restaurantRow(r))),
        h("p", {}, linkButton("/restaurants", "See all restaurants", "btn-secondary")),
      );
    }).catch((err) => {
      if (ctx.signal.aborted) return;
      if (offlineNote(err)) {
        body.replaceChildren(stateBlock({ title: "You're offline", body: "Open the app once with a connection to see restaurants. Saved recipes still work.", actions: [linkButton("/saved", "Open Saved", "btn-primary")], iconName: "wifiOff", level: 3 }));
      } else {
        body.replaceChildren(stateBlock({ title: "Couldn't load restaurants", body: "Check your connection and try again.", actions: [tryAgain(loadRest)], live: true, level: 3 }));
      }
    });
  };
  loadRest();
  return stopInstall;
}

// ---- Install card: shows only when Kai's install button is visible (installable and not standalone) ----
const SNOOZE_KEY = "soflo-install-card-until";
function snoozed() { try { return Number(localStorage.getItem(SNOOZE_KEY)) > Date.now(); } catch { return false; } }
function mountInstallCard(slot) {
  const btn = document.getElementById("install-btn");
  if (!slot || !btn) return null;
  const card = h("section", { class: "card install-card", "aria-labelledby": "install-h", hidden: "" },
    h("div", { class: "card-body" },
      h("h2", { class: "title-3", id: "install-h", text: "Install SoFlo Plates" }),
      h("p", { class: "card-meta", text: "Add it to your Home Screen to open it fast and cook offline." }),
      h("div", { class: "cluster" },
        h("button", { type: "button", class: "btn btn-primary", on: { click: () => btn.click() } }, "Install"),
        h("button", { type: "button", class: "btn btn-ghost", on: { click: () => { try { localStorage.setItem(SNOOZE_KEY, String(Date.now() + 14 * 864e5)); } catch { /* ignore */ } card.hidden = true; } } }, "Not now"),
      ),
    ),
  );
  slot.append(card);
  const sync = () => { card.hidden = btn.hidden || snoozed(); };
  sync();
  const mo = new MutationObserver(sync);
  mo.observe(btn, { attributes: true, attributeFilter: ["hidden"] });
  return () => mo.disconnect();
}
