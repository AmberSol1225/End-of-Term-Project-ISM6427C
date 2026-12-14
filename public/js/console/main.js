// public/js/console/main.js — Agent Console shell: gate first, then a small History-API router.
// Routes (served by the /console/* rewrite to this one page):
//   /console                  Agents
//   /console/agents/:slug     Chat
//   /console/proposals        Proposals (status filter)
//   /console/proposals/:id    Proposal review (full page, Approve and Reject)
// No inline script, no third-party code. The server re-checks the role on every request; this gate is UX only.

import { signOutAndGoHome } from "../auth.js";
import { agentsView } from "./agents.js";
import { chatView } from "./chat.js";
import { $, announce, clear, focusHeading, h, setTitle } from "./dom.js";
import { checkGate, renderGate } from "./gate.js";
import { proposalsView, reviewView } from "./proposals.js";
import { state } from "./state.js";

const view = document.getElementById("view");
const ROUTES = [
  [/^\/console\/?$/, (ctx) => agentsView(ctx), "agents"],
  [/^\/console\/agents\/([a-z0-9-]{1,64})\/?$/, (ctx, m) => chatView(ctx, m[1]), "agents"],
  [/^\/console\/proposals\/?$/, (ctx) => proposalsView(ctx), "proposals"],
  [/^\/console\/proposals\/([A-Za-z0-9-]{1,64})\/?$/, (ctx, m) => reviewView(ctx, m[1]), "proposals"],
];

let token = 0;
let leaveFns = [];

function setCurrentNav(which) {
  for (const a of document.querySelectorAll("#console-nav a")) {
    if (a.dataset.nav === which) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
}

async function route(path) {
  const my = ++token;
  for (const fn of leaveFns.splice(0)) {
    try {
      fn();
    } catch {
      /* a view must not break navigation */
    }
  }
  const ctx = {
    view,
    alive: () => my === token,
    onLeave: (fn) => leaveFns.push(fn),
    navigate,
  };
  for (const [re, fn, nav] of ROUTES) {
    const m = re.exec(path);
    if (m) {
      setCurrentNav(nav);
      window.scrollTo(0, 0);
      await fn(ctx, m);
      return;
    }
  }
  setCurrentNav("");
  setTitle("Not found");
  clear(view).append(h("section", { class: "stack" },
    h("h1", { class: "title-1", tabindex: "-1", text: "We can't find that page" }),
    h("a", { class: "btn btn-primary", href: "/console", "data-route": true, text: "Back to agents" })));
  view.setAttribute("aria-busy", "false");
  focusHeading(view);
}

export function navigate(path, { replace = false } = {}) {
  const url = new URL(path, window.location.origin);
  if (url.origin !== window.location.origin || !url.pathname.startsWith("/console")) {
    window.location.assign(path);
    return;
  }
  const next = url.pathname + url.search;
  if (replace) history.replaceState(null, "", next);
  else history.pushState(null, "", next);
  return route(url.pathname);
}

// Same-origin links under /console marked data-route are handled here (no full page load).
document.addEventListener("click", (ev) => {
  if (ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
  const a = ev.target instanceof Element ? ev.target.closest("a[data-route]") : null;
  if (!a || a.target === "_blank") return;
  ev.preventDefault();
  navigate(a.getAttribute("href"));
});
window.addEventListener("popstate", () => route(window.location.pathname));

function wireChrome(me) {
  $("#console-nav").hidden = false;
  const account = $("#account-btn");
  account.hidden = false;
  const dialog = $("#account-dialog");
  account.addEventListener("click", () => {
    $("#account-email").textContent = me.email || ""; // the email appears only here, never in the title or header
    dialog.showModal();
    $("#account-title").focus();
  });
  $("#account-done").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    $("#account-email").textContent = "";
    account.focus();
  });
  const out = (scope) => async (ev) => {
    const btn = ev.currentTarget;
    for (const b of dialog.querySelectorAll("button")) b.disabled = true;
    btn.setAttribute("aria-busy", "true");
    announce("Signing out…");
    await signOutAndGoHome(scope);
  };
  $("#signout-local").addEventListener("click", out("local"));
  $("#signout-global").addEventListener("click", out("global"));
}


// A retry from a gate screen must not wire the chrome twice.
let booted = false;
async function start() {
  if (booted) return;
  const gate = await checkGate();
  if (!gate.ok) {
    renderGate(view, gate.code, () => {
      view.setAttribute("aria-busy", "true");
      clear(view).append(h("p", { class: "caption", role: "status", text: "Checking access" }));
      start();
    });
    return;
  }
  booted = true;
  state.me = gate.me;
  wireChrome(gate.me);
  await route(window.location.pathname);
}

start();
