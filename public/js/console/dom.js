// public/js/console/dom.js — tiny DOM helpers for the Agent Console.
// Rule: untrusted text (agent replies, proposal titles, diffs, file paths) only ever reaches the page through
// textContent / createTextNode. There is no innerHTML, outerHTML, insertAdjacentHTML or document.write here.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

/**
 * h("div", {class: "x", text: "hi", on: {click: fn}, "aria-label": "y"}, child, "text", ...)
 * Attribute values are set with setAttribute (never as HTML). `true` sets an empty attribute; false/null/undefined skip.
 */
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs && typeof attrs === "object" && !(attrs instanceof Node) && !Array.isArray(attrs)) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === false || v === null || v === undefined) continue;
      if (k === "class") el.className = String(v);
      else if (k === "text") el.textContent = String(v);
      else if (k === "on") for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
      else el.setAttribute(k, v === true ? "" : String(v));
    }
  } else if (attrs !== undefined && attrs !== null) {
    kids.unshift(attrs);
  }
  append(el, kids);
  return el;
}

export function append(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k === null || k === undefined || k === false) continue;
    el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return el;
}

export function clear(el) {
  while (el.firstChild) el.firstChild.remove();
  return el;
}

/** Visually hidden text for screen readers. */
export const sr = (text) => h("span", { class: "visually-hidden", text });

/** One element per paragraph (split on blank lines); single newlines are kept by CSS (white-space: pre-wrap). */
export function setParagraphs(container, text) {
  const parts = String(text).replace(/\r\n/g, "\n").split(/\n{2,}/).map((s) => s.replace(/^\n+|\n+$/g, "")).filter((s) => s.length > 0);
  while (container.children.length > parts.length) container.lastElementChild.remove();
  parts.forEach((p, i) => {
    let node = container.children[i];
    if (!node) {
      node = document.createElement("p");
      container.append(node);
    }
    if (node.textContent !== p) node.textContent = p;
  });
}

/** Polite announcement through the single live region. Clears first so identical text is announced again. */
export function announce(text) {
  const live = document.getElementById("live");
  if (!live) return;
  live.textContent = "";
  window.setTimeout(() => {
    live.textContent = String(text);
  }, 60);
}

export function setTitle(name) {
  // Never the email, never an agent's text: only our own fixed words or a persona name from /api/agents.
  document.title = `${name} · SoFlo Plates`;
}

export function focusHeading(root = document) {
  const h1 = $("h1", root);
  if (h1) {
    h1.setAttribute("tabindex", "-1");
    h1.focus({ preventScroll: false });
  }
}

const fmt = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
export function timeEl(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return document.createTextNode("");
  return h("time", { datetime: d.toISOString(), text: fmt.format(d) });
}

/** Only https: URLs become links (commit links). Anything else returns null. */
export function safeHttpsUrl(value) {
  try {
    const u = new URL(String(value));
    return u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

export function externalLink(href, label) {
  const url = safeHttpsUrl(href);
  if (!url) return null;
  const a = h("a", { class: "link", href: url, target: "_blank", rel: "noopener noreferrer" }, label, sr(" (opens in a new tab)"));
  return a;
}

/** Skeleton rows with a visually hidden status and a slow-network hint after 8 s. */
export function loadingBlock(label, rows = 3) {
  const status = h("p", { class: "caption", role: "status", text: label });
  const slow = h("p", { class: "caption", hidden: true, text: "Still loading. This can take a moment on a slow connection." });
  window.setTimeout(() => {
    if (slow.isConnected) slow.hidden = false;
  }, 8000);
  const root = h("div", { class: "stack-sm", "data-loading": "" }, status, slow);
  for (let i = 0; i < rows; i++) root.append(h("div", { class: "skeleton console-skel-card", "aria-hidden": "true" }));
  return root;
}

export function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

export const MINUS = "−";
