// Small History API router. Views are plain functions: view(ctx) draws into ctx.root and may return a cleanup function.
// Only routes registered here are handled; every other link (How it works, Resources, Guide, Agents, sign-in) is a normal page load.
import { APP_NAME, pageTitle } from "./constants.js";

const routes = [];
let root = null;
let notFoundView = null;
let current = null; // {controller, cleanup}
let internalNavs = 0; // how many in-app navigations happened (so Back can use history.back())
let afterRender = () => {};

export function addRoute(pattern, view) {
  const names = [];
  const re = new RegExp("^" + pattern.replace(/:([a-zA-Z]+)/g, (_, n) => { names.push(n); return "([^/]+)"; }) + "/?$");
  routes.push({ re, names, view });
}

export function matchRoute(pathname) {
  for (const r of routes) {
    const m = r.re.exec(pathname);
    if (m) {
      const params = {};
      r.names.forEach((n, i) => { try { params[n] = decodeURIComponent(m[i + 1]); } catch { params[n] = m[i + 1]; } });
      return { view: r.view, params };
    }
  }
  return null;
}

export const hasInternalHistory = () => internalNavs > 0;

export function navigate(url, { replace = false } = {}) {
  const u = new URL(url, location.origin);
  if (u.origin !== location.origin) { location.assign(u.href); return; }
  if (replace) history.replaceState(null, "", u.pathname + u.search + u.hash);
  else { history.pushState(null, "", u.pathname + u.search + u.hash); internalNavs += 1; }
  render({ scroll: true });
}

function headingEl() {
  return root.querySelector("h1");
}

function makeCtx(match, controller, scroll) {
  const url = new URL(location.href);
  const ctx = {
    root,
    params: match ? match.params : {},
    query: url.searchParams,
    signal: controller.signal,
    navigate,
    /** Set the visible h1 text and the document title together. Pass title for a different <title> (Home). */
    setHeading(text, title) {
      const h1 = headingEl();
      if (h1) h1.textContent = text;
      document.title = title || pageTitle(text);
    },
    /**
     * Move focus to the h1. force=true on a route change; later calls (after data arrives) only move
     * focus when the user has not moved on (focus is on the page body or on a node we replaced).
     */
    focusHeading(force = false) {
      const h1 = headingEl();
      if (!h1) return;
      const a = document.activeElement;
      const lost = !a || a === document.body || !document.contains(a) || a === h1;
      if (force || lost) { h1.setAttribute("tabindex", "-1"); h1.focus({ preventScroll: !force }); }
    },
  };
  ctx._scroll = scroll;
  return ctx;
}

async function render({ scroll = false } = {}) {
  if (current) { current.controller.abort(); try { current.cleanup && current.cleanup(); } catch { /* ignore */ } }
  const controller = new AbortController();
  current = { controller, cleanup: null };
  const match = matchRoute(location.pathname);
  const ctx = makeCtx(match, controller, scroll);
  root.replaceChildren();
  root.removeAttribute("aria-busy");
  document.title = APP_NAME;
  try {
    const cleanup = await (match ? match.view : notFoundView)(ctx);
    if (current.controller === controller) current.cleanup = typeof cleanup === "function" ? cleanup : null;
  } catch (err) {
    console.error("view failed", err);
  }
  if (scroll) window.scrollTo(0, 0);
  ctx.focusHeading(true);
  afterRender(location.pathname);
}

function shouldHandle(a, e) {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
  if (a.target && a.target !== "_self") return false;
  if (a.hasAttribute("download")) return false;
  const u = new URL(a.href, location.href);
  if (u.origin !== location.origin) return false;
  return Boolean(matchRoute(u.pathname));
}

export function start({ root: rootEl, notFound, onRender }) {
  root = rootEl;
  notFoundView = notFound;
  afterRender = onRender || afterRender;
  document.addEventListener("click", (e) => {
    const a = e.target instanceof Element ? e.target.closest("a[href]") : null;
    if (!a || !shouldHandle(a, e)) return;
    e.preventDefault();
    const u = new URL(a.href, location.href);
    if (u.pathname === location.pathname && u.search === location.search) { render({ scroll: true }); return; }
    navigate(u.pathname + u.search + u.hash);
  });
  // The header search form works without JS (GET /search?q=); with JS we stay in the app.
  document.addEventListener("submit", (e) => {
    const form = e.target;
    if (!(form instanceof HTMLFormElement) || !form.matches("[data-route-form]")) return;
    e.preventDefault();
    const q = new FormData(form).get("q");
    navigate("/search" + (q ? `?q=${encodeURIComponent(String(q))}` : ""));
  });
  window.addEventListener("popstate", () => render({ scroll: false }));
  return render({ scroll: false });
}
