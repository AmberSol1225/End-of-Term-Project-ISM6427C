// Pieces shared by several views. All text goes in through textContent (see dom.js).
import { h, safeUrl } from "../dom.js";
import { icon } from "../icons.js";
import { saveForOffline, removeSaved, isSaved } from "../sw-register.js";
import { announce, toast } from "../ui.js";
import { navigate } from "../router.js";

export const MATCH_HELP = [
  ["Close match:", " the recipe has a very similar name, cuisine and ingredients."],
  ["Similar dish:", " the same idea with some differences, so read the ingredients first."],
  ["No home recipe yet:", " we couldn't find a recipe close enough, so we show none instead of a wrong one."],
];

/** Plain-words match label. Colour only reinforces the text. */
export function matchBadge(label) {
  const kind = label === "Close match" ? "badge badge-success" : label === "Similar dish" ? "badge badge-warm" : "badge";
  return h("span", { class: kind, text: label });
}
export const completenessChip = (c) =>
  c && typeof c.score === "number" ? h("span", { class: "chip", text: `Recipe completeness ${c.score}/100` }) : null;

/** Name element with lang for Spanish / Haitian Creole dish names. */
export function nameEl(tag, cls, name, lang) {
  return h(tag, { class: cls, lang: lang && lang !== "en" ? lang : null, text: name });
}

export function mealImage(url, { alt = "", width = 350, height = 233, eager = false } = {}) {
  const src = safeUrl(url);
  if (!src || !src.startsWith("https://www.themealdb.com/")) return h("div", { class: "photo-placeholder", "aria-hidden": "true" }, icon("utensils"));
  return h("img", { src, alt, width, height, loading: eager ? "eager" : "lazy", decoding: "async" });
}

export function backLink(href, label) {
  return h("a", { class: "btn btn-ghost back-link", href }, icon("chevronLeft"), label);
}

export function externalLink(href, text, cls = "link") {
  const url = safeUrl(href);
  if (!url) return null;
  return h("a", { class: cls, href: url, target: "_blank", rel: "noopener noreferrer" }, text, h("span", { class: "visually-hidden", text: " (opens in a new tab)" }));
}

export function disclosure(summary, ...content) {
  return h("details", { class: "disclosure" }, h("summary", { text: summary }), h("div", { class: "disclosure-body" }, ...content));
}

export function matchHelp() {
  return disclosure("What's this?", ...MATCH_HELP.map(([b, t]) => h("p", {}, h("strong", { text: b }), t)));
}

// ---- Saved recipes (Kai's helpers in sw-register.js do the caching; we remember the save date on this device) ----
const SAVED_AT_KEY = "soflo-saved-at";
function readDates() {
  try { return JSON.parse(localStorage.getItem(SAVED_AT_KEY) || "{}") || {}; } catch { return {}; }
}
export function savedDate(id) { return readDates()[id] || null; }
function writeDate(id, on) {
  try {
    const all = readDates();
    if (on) all[id] = new Date().toISOString().slice(0, 10); else delete all[id];
    localStorage.setItem(SAVED_AT_KEY, JSON.stringify(all));
  } catch { /* private mode */ }
}

/** Save a meal for offline. Resolves {ok, error?}. Records the date on success. */
export async function saveMeal(meal) {
  const res = await saveForOffline(meal.id, meal.imageMedium || meal.image || null);
  if (res && res.ok) writeDate(meal.id, true);
  return res || { ok: false, error: "unknown" };
}
export async function unsaveMeal(meal) {
  const ok = await removeSaved(meal.id, meal.imageMedium || meal.image || null);
  writeDate(meal.id, false);
  return ok;
}

export const SAVE_FAIL = { title: "Couldn't save this recipe", body: "Your phone is short on space, or you're offline. Remove one from Saved and try again." };

/**
 * A toggle button: "Save for offline" <-> "Saved. Remove". aria-pressed carries the state; result goes to the live region.
 * getMeal() returns the meal object ({id, imageMedium|image}) when needed (the hero only has summary data).
 */
export function saveButton(getMeal, { cls = "btn btn-secondary", onChange } = {}) {
  const btn = h("button", { type: "button", class: cls, "aria-pressed": "false" }, h("span", { text: "Save for offline" }));
  const label = btn.querySelector("span");
  const paint = (saved) => { btn.setAttribute("aria-pressed", saved ? "true" : "false"); label.textContent = saved ? "Saved. Remove" : "Save for offline"; };
  const meal0 = getMeal();
  if (meal0) isSaved(meal0.id).then(paint).catch(() => {});
  btn.addEventListener("click", async () => {
    const meal = getMeal();
    if (!meal) return;
    btn.disabled = true;
    try {
      if (btn.getAttribute("aria-pressed") === "true") {
        await unsaveMeal(meal); paint(false); announce("Removed from Saved.");
      } else {
        const res = await saveMeal(meal);
        if (res.ok) { paint(true); announce("Saved for offline."); } else {
          announce(`${SAVE_FAIL.title}. ${SAVE_FAIL.body}`);
          toast({ message: `${SAVE_FAIL.title}. ${SAVE_FAIL.body}`, actions: [{ label: "Open Saved", onClick: () => navigate("/saved") }] });
        }
      }
      onChange && onChange();
    } finally { btn.disabled = false; }
  });
  return btn;
}
