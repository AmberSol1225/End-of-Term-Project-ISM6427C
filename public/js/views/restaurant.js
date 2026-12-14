// One restaurant and its ranked signature dishes (Wren section 4.3).
import { h, safeUrl, formatDay } from "../dom.js";
import { icon } from "../icons.js";
import { getRestaurant, ApiError } from "../api.js";
import { announce, stateBlock, tryAgain, linkButton, skeletonCards, slowNotice } from "../ui.js";
import { backLink, matchBadge, completenessChip, nameEl, mealImage, externalLink, matchHelp } from "./common.js";

function hostOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return null; }
}

function dishCard(d, slug) {
  const hasRecipe = Boolean(d.idMeal);
  const label = d.match && d.match.label ? d.match.label : "No home recipe yet";
  const sources = (d.sources || []).map((s) => ({ url: safeUrl(s.url), checked: s.checked })).filter((s) => s.url);
  const title = nameEl("h3", "card-title", d.name, d.nameLang);
  if (hasRecipe) {
    title.textContent = "";
    title.append(h("a", { class: "card-link", href: `/recipe/${encodeURIComponent(d.idMeal)}?r=${encodeURIComponent(slug)}&dish=${encodeURIComponent(d.rank)}`, lang: d.nameLang && d.nameLang !== "en" ? d.nameLang : null, text: d.name }));
  }
  const body = h("div", { class: "card-body" },
    h("p", { class: "eyebrow", text: `Signature dish #${d.rank}` }),
    title,
    h("div", { class: "cluster" }, matchBadge(label), hasRecipe ? completenessChip(d.completeness) : null),
    hasRecipe ? null : h("p", { class: "card-meta", text: "We couldn't find a TheMealDB recipe close enough to this dish, so we show none instead of a wrong one." }),
    hasRecipe ? h("p", { class: "card-meta" }, "Cook the home version") : null,
  );
  const extras = h("div", { class: "card-footer stack-sm dish-extras" },
    label !== "No home recipe yet" ? matchHelp() : null,
    sources.length ? h("details", { class: "disclosure" },
      h("summary", { text: "Where we found this dish" }),
      h("div", { class: "disclosure-body" }, h("ul", { class: "plain-list" }, sources.map((s) =>
        h("li", {}, externalLink(s.url, hostOf(s.url) || "Source"), s.checked ? ` (checked ${formatDay(s.checked)})` : "")))),
    ) : null,
  );
  return h("li", { class: "card dish-card" },
    h("div", { class: "card-media" }, hasRecipe ? mealImage(d.thumb, { alt: "", width: 350, height: 263 }) : h("div", { class: "photo-placeholder", "aria-hidden": "true" }, icon("utensils"))),
    body, extras,
  );
}

export function restaurantView(ctx) {
  const slug = ctx.params.slug;
  ctx.root.append(h("h1", { class: "page-title", tabindex: "-1", text: "Restaurant" }));
  ctx.setHeading("Restaurant");
  const host = h("div", { class: "stack-lg" });
  ctx.root.prepend(backLink("/restaurants", "Restaurants"));
  ctx.root.append(host);

  const load = () => {
    host.replaceChildren(skeletonCards(3));
    announce("Loading dishes");
    const stop = slowNotice(host, ctx.signal);
    getRestaurant(slug, { signal: ctx.signal }).then((data) => {
      stop();
      if (ctx.signal.aborted) return;
      const r = data.restaurant;
      ctx.setHeading(r.name);
      const where = [r.cuisine, r.city, r.county].filter(Boolean).join(" · ");
      const checkedDates = (r.sources || []).map((s) => s.checked).filter(Boolean).sort();
      const lastChecked = checkedDates.length ? checkedDates[checkedDates.length - 1] : null;
      const site = r.website ? externalLink(r.website, [h("span", { text: "Visit website" }), " "], "btn btn-secondary btn-sm") : null;
      const head = h("div", { class: "stack-sm" },
        h("p", { class: "meta", text: where }),
        lastChecked ? h("p", { class: "caption", text: `Dishes picked from the restaurant's menu and local press. Last checked ${new Date(`${lastChecked}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "short", day: "numeric" })}.` }) : null,
        site ? h("div", {}, site) : null,
      );
      const dishes = (data.dishes || []).slice().sort((a, b) => a.rank - b.rank);
      const content = dishes.length
        ? h("section", { class: "stack", "aria-labelledby": "dishes-h" },
            h("h2", { class: "section-title", id: "dishes-h", text: "Signature dishes" }),
            h("ol", { class: "grid dish-grid", role: "list" }, dishes.map((d) => dishCard(d, r.slug))))
        : stateBlock({ title: "No dishes yet", body: "We're still adding this restaurant's signature dishes.", actions: [linkButton("/restaurants", "Back to restaurants", "btn-primary")], iconName: "utensils" });
      host.replaceChildren(head, content,
        h("p", { class: "caption" }, h("a", { class: "link", href: "/how-it-works#labels", text: "How we choose signature dishes" }), ". ", data.disclaimer || "Not affiliated with the restaurants listed."),
        h("p", { class: "attribution" }, "Recipe data and imagery: ", h("a", { href: "https://www.themealdb.com/", target: "_blank", rel: "noopener noreferrer", text: "TheMealDB" }), "."));
      ctx.focusHeading();
    }).catch((err) => {
      stop();
      if (ctx.signal.aborted) return;
      if (err instanceof ApiError && err.kind === "notfound") {
        ctx.setHeading("Restaurant not found");
        host.replaceChildren(stateBlock({ title: "We can't find that restaurant", body: "It may have been removed.", actions: [linkButton("/restaurants", "See restaurants", "btn-primary")] }));
        ctx.focusHeading();
      } else if (err instanceof ApiError && err.kind === "offline") {
        host.replaceChildren(stateBlock({ title: "You're offline", body: "This restaurant isn't saved on your phone yet. Your saved recipes still work.", actions: [linkButton("/saved", "Open Saved", "btn-primary")], iconName: "wifiOff" }));
      } else {
        host.replaceChildren(stateBlock({ title: "Couldn't load this restaurant", body: "Check your connection and try again.", actions: [tryAgain(load)], live: true }));
      }
    });
  };
  load();
}
