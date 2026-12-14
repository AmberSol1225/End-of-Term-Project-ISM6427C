// public/js/console/gate.js — the UX gate in front of the console (the server re-checks every request).
// Order (Wren §1.2): session? -> /api/me -> role -> aal2. Only a neutral skeleton shows until it passes.
// Copy: Wren §10.8 (no access) and §10.9 (GATE_COPY from auth.js). Never shows the role or the email here.

import { GATE_COPY, ROUTES, getMe, getSession, isConsoleUser, signOut, signOutAndGoHome } from "../auth.js";
import { clear, focusHeading, h, setTitle } from "./dom.js";

/** Resolves {ok:true, me} or {ok:false, code}. Navigates away (and never resolves) for sign-in and authenticator. */
export async function checkGate() {
  let session = null;
  try {
    session = await getSession();
  } catch (e) {
    const code = e && e.code === "config_missing" ? "config_missing" : navigator.onLine === false ? "offline" : "auth_unavailable";
    return { ok: false, code };
  }
  if (!session) return goTo(ROUTES.login);

  const r = await getMe();
  if (!r.ok) {
    if (r.code === "auth_required" || r.code === "auth_invalid") {
      await signOut("local");
      return goTo(ROUTES.login);
    }
    if (r.code === "mfa_required") return goTo(ROUTES.mfa);
    return { ok: false, code: normaliseCode(r.code) };
  }
  if (!isConsoleUser(r.me)) return { ok: false, code: "forbidden_role" };
  if (r.me.aal !== "aal2") return goTo(ROUTES.mfa);
  return { ok: true, me: r.me };
}

function goTo(path) {
  window.location.replace(path);
  return new Promise(() => {}); // the page is leaving
}

function normaliseCode(code) {
  if (code === "unavailable" || code === "failed" || code === "server_error") return "auth_unavailable";
  return GATE_COPY[code] ? code : "auth_unavailable";
}

/** Gate codes the server (or checkGate) can return. Used by views to decide "show a gate screen" vs "show an inline error". */
export function isGateCode(code) {
  return ["auth_required", "auth_invalid", "no_profile", "profile_mismatch", "forbidden_role", "mfa_required", "auth_unavailable", "config_missing", "bad_origin", "offline"].includes(code);
}

/**
 * Replace the whole view with a gate screen. `retry` is called by "Try again".
 * Returns nothing; focus moves to the h1.
 */
export function renderGate(view, code, retry) {
  const noAccess = code === "forbidden_role" || code === "profile_mismatch";
  const copy = GATE_COPY[code] || GATE_COPY.auth_unavailable;
  let title = copy.title;
  let message = copy.message;
  if (noAccess) {
    title = "You don't have access to the Agent Console";
    message = "You're signed in, but this area is only for the project lead.";
  } else if (code === "offline") {
    title = "You're offline or the connection dropped";
    message = "The Agent Console needs a connection.";
  }
  const actions = h("div", { class: "cluster console-actions-row" });
  for (const a of copy.actions) {
    if (a === "sign_in") actions.append(h("a", { class: "btn btn-primary", href: ROUTES.login, text: "Sign in" }));
    else if (a === "enter_code") actions.append(h("a", { class: "btn btn-primary", href: ROUTES.mfa, text: "Enter code" }));
    else if (a === "home") actions.append(h("a", { class: "btn btn-secondary", href: ROUTES.home, text: "Back to home" }));
    else if (a === "sign_out") actions.append(h("button", { type: "button", class: "btn btn-secondary", on: { click: () => signOutAndGoHome("local") }, text: "Sign out" }));
    else if (a === "retry") actions.append(h("button", { type: "button", class: "btn btn-primary", on: { click: () => retry && retry() }, text: "Try again" }));
    else if (a === "reload") actions.append(h("button", { type: "button", class: "btn btn-primary", on: { click: () => window.location.reload() }, text: "Reload" }));
  }
  clear(view);
  view.setAttribute("aria-busy", "false");
  view.append(
    h("section", { class: "stack console-gate", "data-gate": code },
      h("h1", { class: "title-1", tabindex: "-1", text: title }),
      h("p", { text: message }),
      actions),
  );
  setTitle(noAccess ? "No access" : title.length > 40 ? "Agent Console" : title);
  focusHeading(view);
}
