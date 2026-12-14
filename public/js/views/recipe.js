// Recipe: ingredients, steps, kitchen mode, video, save for offline, TheMealDB credit (Wren section 5).
import { h, safeUrl } from "../dom.js";
import { icon } from "../icons.js";
import { getMeal, getRestaurant, ApiError } from "../api.js";
import { announce, stateBlock, tryAgain, linkButton, toast } from "../ui.js";
import { hasInternalHistory, navigate } from "../router.js";
import { backLink, matchBadge, completenessChip, externalLink, matchHelp, disclosure, mealImage, saveButton, SAVE_FAIL } from "./common.js";

const KITCHEN_KEY = "soflo-kitchen";
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
};

/** youtube-nocookie embed URL from a YouTube watch/short link, or null. Video ids are 11 chars of [A-Za-z0-9_-]. */
export function embedUrl(link) {
  const url = safeUrl(link);
  if (!url) return null;
  try {
    const u = new URL(url);
    let id = null;
    if (/(^|\.)youtube\.com$/.test(u.hostname)) id = u.searchParams.get("v");
    else if (u.hostname === "youtu.be") id = u.pathname.slice(1);
    return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : null;
  } catch { return null; }
}

export function recipeView(ctx) {
  const id = ctx.params.id;
  const slug = /^[a-z0-9-]{1,80}$/.test(ctx.query.get("r") || "") ? ctx.query.get("r") : null;
  const rank = /^\d{1,2}$/.test(ctx.query.get("dish") || "") ? Number(ctx.query.get("dish")) : null;
  const fromSaved = ctx.query.get("from") === "saved";

  ctx.root.append(h("h1", { class: "page-title recipe-title", tabindex: "-1", text: "Recipe" }));
  ctx.setHeading("Recipe");
  const topBar = h("div", { class: "recipe-top cluster cluster-between" });
  const host = h("div", { class: "stack-lg recipe" });
  ctx.root.prepend(topBar);
  ctx.root.append(host);

  // Back control
  let backEl;
  if (slug) backEl = backLink(`/restaurants/${encodeURIComponent(slug)}`, "Restaurant");
  else if (fromSaved) backEl = backLink("/saved", "Saved");
  else if (hasInternalHistory()) backEl = h("button", { type: "button", class: "btn btn-ghost back-link", on: { click: () => history.back() } }, icon("chevronLeft"), "Back");
  else backEl = backLink("/restaurants", "Restaurants");
  topBar.append(backEl);

  let cleanups = [];
  let kitchen = store.get(KITCHEN_KEY) === "1";
  const kitchenBtns = [];
  let awake = null; // {input, want}
  let lock = null;
  let wantLock = false;

  async function acquire() {
    if (!wantLock || !("wakeLock" in navigator) || document.visibilityState !== "visible") return;
    try { lock = await navigator.wakeLock.request("screen"); lock.addEventListener("release", () => { lock = null; }); } catch { lock = null; }
  }
  function release() { if (lock) { lock.release().catch(() => {}); lock = null; } }
  const onVisible = () => { if (document.visibilityState === "visible") acquire(); };
  document.addEventListener("visibilitychange", onVisible);
  cleanups.push(() => document.removeEventListener("visibilitychange", onVisible), release, () => ctx.root.classList.remove("kitchen"));

  function paintKitchen(announceIt) {
    ctx.root.classList.toggle("kitchen", kitchen);
    kitchenBtns.forEach((b) => b.setAttribute("aria-pressed", String(kitchen)));
    if (awake) {
      awake.wrap.hidden = !kitchen;
    }
    if (kitchen && "wakeLock" in navigator && awake && awake.input.checked) { wantLock = true; acquire(); } else { wantLock = false; release(); }
    if (announceIt) announce(kitchen ? "Kitchen mode on" : "Kitchen mode off");
  }
  function kitchenButton() {
    const b = h("button", { type: "button", class: "btn btn-secondary kitchen-toggle", "aria-pressed": String(kitchen), text: "Kitchen mode" });
    b.addEventListener("click", () => { kitchen = !kitchen; store.set(KITCHEN_KEY, kitchen ? "1" : "0"); paintKitchen(true); });
    kitchenBtns.push(b);
    return b;
  }
  topBar.append(kitchenButton());

  const load = () => {
    host.replaceChildren(
      h("div", { class: "skeleton-media recipe-skeleton", "aria-hidden": "true" }),
      h("div", { class: "stack", "aria-hidden": "true" }, [1, 2, 3, 4, 5, 6].map(() => h("div", { class: "skeleton-line" }))),
    );
    announce("Loading recipe");
    if (!/^\d{1,12}$/.test(id)) { fail(new ApiError("notfound", 404)); return; }
    const mealP = getMeal(id, { signal: ctx.signal });
    const restP = slug && rank !== null ? getRestaurant(slug, { signal: ctx.signal }).catch(() => null) : Promise.resolve(null);
    Promise.all([mealP, restP]).then(([meal, rest]) => {
      if (ctx.signal.aborted) return;
      draw(meal, rest);
    }).catch((err) => { if (!ctx.signal.aborted) fail(err); });
  };

  function fail(err) {
    if (err instanceof ApiError && err.kind === "notfound") {
      ctx.setHeading("Recipe not found");
      host.replaceChildren(stateBlock({ title: "We can't find that recipe", body: "TheMealDB may have removed it.", actions: [linkButton("/saved", "Open Saved", "btn-primary")] }));
      ctx.focusHeading();
    } else if (err instanceof ApiError && err.kind === "offline") {
      host.replaceChildren(stateBlock({ title: "This recipe isn't saved", body: "Save recipes to use them offline.", actions: [linkButton("/saved", "Open Saved", "btn-primary")], iconName: "wifiOff" }));
    } else {
      host.replaceChildren(stateBlock({ title: "TheMealDB isn't responding", body: "Your saved recipes still work.", actions: [tryAgain(load), linkButton("/saved", "Open Saved")], live: true }));
    }
  }

  function draw(meal, rest) {
    ctx.setHeading(meal.name);
    const dish = rest && rest.dishes ? rest.dishes.find((d) => d.rank === rank) : null;
    if (rest && rest.restaurant && backEl.classList.contains("back-link") && slug) {
      backEl.replaceChildren(icon("chevronLeft"), rest.restaurant.name);
    }

    // Match label for this dish at this restaurant, when we came from one
    const label = dish && dish.idMeal === meal.id && dish.match ? dish.match.label : null;
    const chips = h("div", { class: "cluster recipe-chips" },
      label && label !== "No home recipe yet" ? matchBadge(label) : null,
      completenessChip(meal.completeness),
      meal.category ? h("span", { class: "chip", text: meal.category }) : null,
      meal.area ? h("span", { class: "chip", text: meal.area }) : null,
    );
    const moreAbout = h("details", { class: "disclosure kitchen-more" },
      h("summary", { text: "More about this recipe" }),
      h("div", { class: "disclosure-body stack-sm" }, chips.cloneNode(true)),
    );
    const helps = h("div", { class: "stack-sm recipe-helps" },
      label ? matchHelp() : null,
      disclosure("About completeness", h("p", { text: "Based on how complete the recipe's ingredients, steps and media are. It isn't a rating and it doesn't say how it tastes." })),
    );

    // Ingredients with checks that stay on this phone
    const checkKey = `soflo-checks:${id}`;
    let checked = new Set();
    try { checked = new Set(JSON.parse(store.get(checkKey) || "[]")); } catch { /* ignore */ }
    const ingredients = (meal.ingredients || []).map((ing, i) => {
      const input = h("input", { type: "checkbox", checked: checked.has(i) ? true : null });
      input.checked = checked.has(i);
      input.addEventListener("change", () => { if (input.checked) checked.add(i); else checked.delete(i); store.set(checkKey, JSON.stringify([...checked])); });
      return h("li", {}, h("label", {}, input,
        ing.measure ? h("span", { class: "ingredient-measure", text: ing.measure }) : h("span", { class: "ingredient-measure measure-blank", text: "Amount not listed" }),
        h("span", { class: "ingredient-name", text: ing.name })));
    });

    // Kitchen controls
    const wakeSupported = "wakeLock" in navigator;
    const wakeInput = h("input", { type: "checkbox", id: "wake", checked: wakeSupported ? true : null, disabled: wakeSupported ? null : true });
    wakeInput.checked = wakeSupported;
    const wakeWrap = h("div", { class: "field field-check wake-field", hidden: kitchen ? null : "" },
      wakeInput, h("label", { for: "wake", text: "Keep screen awake" }),
      wakeSupported ? null : h("span", { class: "caption", text: "Your browser can't keep the screen on." }));
    awake = { input: wakeInput, wrap: wakeWrap };
    wakeInput.addEventListener("change", () => paintKitchen(false));

    // Video: link always, embed only after a tap (no autoplay, nothing loads from YouTube until then)
    const watch = safeUrl(meal.youtube);
    const embed = embedUrl(meal.youtube);
    const videoBox = h("div", { class: "video-box" });
    const video = watch ? h("section", { class: "stack-sm", "aria-labelledby": "video-h" },
      h("h2", { class: "section-title", id: "video-h", text: "Video" }),
      h("div", { class: "cluster" },
        embed ? h("button", { type: "button", class: "btn btn-secondary", on: { click: (e) => {
          const b = e.currentTarget;
          const frame = h("iframe", { src: embed, title: `Video: ${meal.name}`, width: 560, height: 315, loading: "lazy", allowfullscreen: true, referrerpolicy: "strict-origin-when-cross-origin", allow: "encrypted-media; picture-in-picture" });
          videoBox.replaceChildren(frame);
          b.hidden = true;
          frame.focus();
        } } }, icon("play"), "Play video here") : null,
        externalLink(watch, "Watch on YouTube", "btn btn-secondary"),
      ),
      videoBox) : null;

    const steps = meal.steps && meal.steps.length
      ? h("ol", { class: "recipe-steps", role: "list" }, meal.steps.map((s) => h("li", {}, h("span", { text: s }))))
      : h("p", { class: "meta", text: "This recipe doesn't list separate steps. Open the original recipe or TheMealDB for the full text." });

    const saveBtn = () => saveButton(() => meal, { cls: "btn btn-primary" });
    const bar = h("div", { class: "recipe-bar glass" }, saveBtn(), kitchenButton());

    const mealLink = safeUrl(meal.mealUrl) || "https://www.themealdb.com/";
    host.replaceChildren(
      h("div", { class: "recipe-hero" }, mealImage(meal.image, { alt: meal.name, width: 500, height: 500, eager: true })),
      dish
        ? h("p", { class: "inspired", lang: null }, "Home-cook version inspired by ", h("span", { lang: dish.nameLang && dish.nameLang !== "en" ? dish.nameLang : null, text: dish.name }), ` at ${rest.restaurant.name}. Not the restaurant's own recipe.`)
        : null,
      h("div", { class: "stack-sm" }, chips, moreAbout, helps),
      wakeWrap,
      h("nav", { class: "cluster jump", "aria-label": "Jump to" }, h("a", { class: "chip", href: "#ingredients-h", text: "Ingredients" }), h("a", { class: "chip", href: "#steps-h", text: "Steps" })),
      h("section", { class: "stack-sm", "aria-labelledby": "ingredients-h" },
        h("h2", { class: "section-title", id: "ingredients-h", text: `Ingredients (${ingredients.length})` }),
        h("p", { class: "caption", text: "Measures are shown as TheMealDB wrote them. Checks stay on this phone." }),
        h("ul", { class: "ingredients", role: "list" }, ingredients)),
      h("section", { class: "stack-sm", "aria-labelledby": "steps-h" }, h("h2", { class: "section-title", id: "steps-h", text: "Steps" }), steps),
      video,
      meal.source ? h("p", {}, externalLink(meal.source, "Original recipe")) : null,
      disclosure("Allergies and diets", h("p", { text: "TheMealDB isn't checked for allergies or diets. Read every ingredient before you cook." })),
      h("p", { class: "attribution" },
        "Recipe data and imagery: ", h("a", { href: "https://www.themealdb.com/", target: "_blank", rel: "noopener noreferrer", text: "TheMealDB" }), " (https://www.themealdb.com/). ",
        "View ", externalLink(mealLink, meal.name), " on TheMealDB."),
      bar,
    );
    paintKitchen(false);
    ctx.focusHeading();
  }

  load();
  return () => cleanups.forEach((fn) => fn());
}
