// Saved recipes (Wren section 6.1). Reads Cache Storage through sw-register.js, so it works offline.
import { h, formatDay } from "../dom.js";
import { listSaved, saveForOffline } from "../sw-register.js";
import { stateBlock, linkButton, tryAgain, toast, announce, skeletonRows } from "../ui.js";
import { mealImage, savedDate, unsaveMeal } from "./common.js";
import { icon } from "../icons.js";

async function restore(meal) {
  // Undo: put the JSON back into the "saved" cache (works offline), then refresh the image when online.
  const cache = await caches.open("saved");
  await cache.put(`/api/meal/${encodeURIComponent(meal.id)}`, new Response(JSON.stringify(meal), { headers: { "content-type": "application/json" } }));
  try { if (navigator.onLine) await saveForOffline(meal.id, meal.imageMedium || meal.image || null); } catch { /* image is optional */ }
}

export function savedView(ctx) {
  ctx.root.append(h("h1", { class: "page-title", tabindex: "-1", text: "Saved" }));
  ctx.setHeading("Saved");
  const host = h("div", { class: "stack-lg" });
  ctx.root.append(host);

  function row(meal, ul, refresh) {
    const date = savedDate(meal.id);
    const li = h("li", { class: "saved-row" });
    const link = h("a", { class: "list-item", href: `/recipe/${encodeURIComponent(meal.id)}?from=saved` },
      h("span", { class: "thumb" }, mealImage(meal.imageSmall || meal.imageMedium, { alt: "", width: 56, height: 56 })),
      h("span", { class: "list-item-body" },
        h("span", { class: "list-item-title", text: meal.name }),
        date ? h("span", { class: "list-item-meta", text: `Saved ${formatDay(date)}` }) : null),
    );
    const remove = h("button", { type: "button", class: "btn btn-secondary btn-sm", "aria-label": `Remove ${meal.name}` }, "Remove");
    remove.addEventListener("click", async () => {
      const next = li.nextElementSibling ? li.nextElementSibling.querySelector("a") : null;
      await unsaveMeal(meal);
      li.remove();
      if (next) next.focus(); else if (!ul.children.length) { refresh(); ctx.focusHeading(true); } else ctx.focusHeading(true);
      toast({ message: `Removed ${meal.name}.`, actions: [{ label: "Undo", onClick: async () => { await restore(meal); refresh(); announce(`${meal.name} is saved again.`); } }] });
    });
    li.append(link, remove);
    return li;
  }

  async function load() {
    host.replaceChildren(skeletonRows(4));
    announce("Loading saved recipes");
    let meals;
    try { meals = await listSaved(); } catch {
      host.replaceChildren(stateBlock({ title: "Couldn't open saved recipes", body: "Your browser blocked storage for this site.", actions: [linkButton("/how-it-works#offline", "Learn how", "btn-primary")], live: true }));
      return;
    }
    if (ctx.signal.aborted) return;
    if (!meals.length) {
      host.replaceChildren(stateBlock({ title: "No saved recipes yet", body: "Tap Save for offline on any recipe to keep it here, even without signal.", actions: [linkButton("/restaurants", "Browse restaurants", "btn-primary")], iconName: "bookmark" }));
      ctx.focusHeading();
      return;
    }
    meals.sort((a, b) => a.name.localeCompare(b.name));
    const ul = h("ul", { class: "list saved-list" });
    ul.append(...meals.map((m) => row(m, ul, load)));
    host.replaceChildren(
      navigator.onLine ? null : h("p", { class: "alert alert-info" }, "Saved recipes work offline."),
      ul,
      h("p", { class: "caption" }, "If you don't open the site for about a week, Safari on iPhone may clear saved recipes. Opening the app from your Home Screen helps."),
      h("p", { class: "attribution" }, "Recipe data and imagery: ", h("a", { href: "https://www.themealdb.com/", target: "_blank", rel: "noopener noreferrer", text: "TheMealDB" }), "."),
    );
    ctx.focusHeading();
  }
  load();
}
