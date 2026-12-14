// Shared UI pieces: live announcements, toasts, state blocks (empty / error / offline), skeletons.
import { h } from "./dom.js";
import { icon } from "./icons.js";

let statusTimer = 0;
/** Polite announcement through the one live region in the shell (#status-region). */
export function announce(message) {
  const region = document.getElementById("status-region");
  if (!region) return;
  clearTimeout(statusTimer);
  region.textContent = "";
  statusTimer = setTimeout(() => { region.textContent = message; }, 60);
}

/**
 * Toast above the tab bar. Sticky toasts stay until dismissed; others close after 8 s (12 s with actions) and have a Dismiss button.
 * Never steals focus. Returns { close }.
 */
export function toast({ message, actions = [], sticky = false }) {
  const region = document.getElementById("toast-region");
  const el = h("div", { class: "toast glass glass--thick" });
  const close = () => { clearTimeout(timer); el.remove(); };
  el.append(h("p", { text: message }));
  for (const a of actions) {
    el.append(h("button", { type: "button", class: "btn btn-ghost btn-sm", on: { click: () => { close(); a.onClick && a.onClick(); } } }, a.label));
  }
  if (!actions.length || !sticky) el.append(h("button", { type: "button", class: "btn btn-ghost btn-icon btn-sm", "aria-label": "Dismiss", on: { click: close } }, icon("x")));
  region.append(el);
  let timer = 0;
  if (!sticky) {
    timer = setTimeout(close, actions.length ? 12000 : 8000);
    const pause = () => clearTimeout(timer);
    el.addEventListener("pointerenter", pause);
    el.addEventListener("focusin", pause);
  }
  return { close };
}

/** Title + sentence + actions. Used for empty, error and offline states. */
export function stateBlock({ title, body, actions = [], iconName = "alert", live = false, level = 2 }) {
  const el = h("div", { class: "empty-state", role: live ? "alert" : null },
    icon(iconName),
    h(`h${level}`, { class: "empty-state-title", text: title }),
    body ? h("p", { text: body }) : null,
    actions.length ? h("div", { class: "cluster state-actions" }, actions) : null,
  );
  return el;
}

export const tryAgain = (fn, label = "Try again") =>
  h("button", { type: "button", class: "btn btn-primary", on: { click: fn } }, label);
export const linkButton = (href, label, kind = "btn-secondary") => h("a", { class: `btn ${kind}`, href }, label);

/** Skeleton stand-ins. aria-hidden: the loading text is announced once through announce(). */
export function skeletonRows(n = 6) {
  const ul = h("ul", { class: "list skeleton-list", "aria-hidden": "true" });
  for (let i = 0; i < n; i++) {
    ul.append(h("li", { class: "list-item" }, h("div", { class: "list-item-body" }, h("div", { class: "skeleton-line" }), h("div", { class: "skeleton-line short" }))));
  }
  return ul;
}
export function skeletonCards(n = 3) {
  const wrap = h("div", { class: "grid", "aria-hidden": "true" });
  for (let i = 0; i < n; i++) {
    wrap.append(h("div", { class: "card" }, h("div", { class: "skeleton-media" }), h("div", { class: "card-body" }, h("div", { class: "skeleton-line" }), h("div", { class: "skeleton-line short" }))));
  }
  return wrap;
}

/** Show "Still loading..." under a skeleton after 8 s; returns a stop function. */
export function slowNotice(host, signal) {
  const t = setTimeout(() => {
    if (!signal.aborted && host.isConnected) host.append(h("p", { class: "caption slow-note", text: "Still loading. This can take a moment on a slow connection." }));
  }, 8000);
  return () => { clearTimeout(t); host.querySelectorAll(".slow-note").forEach((n) => n.remove()); };
}
