// public/js/console/errors.js — one place that turns an ApiError into a screen or an inline message.
import { isGateCode, renderGate } from "./gate.js";
import { h } from "./dom.js";

/**
 * If `err` is a gate problem (role lost, session ended, service down, offline) replace the view with the gate screen
 * and return true. Otherwise return false and let the caller show an inline error.
 */
export function handleGate(err, view, retry) {
  if (!err || err.name !== "ApiError") return false;
  let code = err.code;
  if (err.offline && code === "unavailable") code = navigator.onLine === false ? "offline" : "unavailable";
  if (err.status === 403 && code === "mfa_required") {
    window.location.replace("/auth/mfa.html");
    return true;
  }
  if (code === "auth_required" || code === "auth_invalid") {
    window.location.replace("/auth/login.html");
    return true;
  }
  if (isGateCode(code) || code === "rate_limited") {
    renderGate(view, code, retry);
    return true;
  }
  return false;
}

/** Inline error block: title, one sentence, optional action buttons. */
export function inlineError(title, message, actions = []) {
  return h("div", { class: "alert alert-error console-inline-error", role: "alert", tabindex: "-1" },
    h("div", { class: "stack-sm" },
      h("p", { class: "alert-title", text: title }),
      message ? h("p", { text: message }) : null,
      actions.length ? h("div", { class: "cluster console-actions-row" }, actions) : null));
}

export function button(label, onClick, cls = "btn btn-secondary") {
  return h("button", { type: "button", class: cls, on: { click: onClick }, text: label });
}

/** "Couldn't reach the server" style copy for a failed list load. */
export function loadError(err, what, retry) {
  if (err && err.offline) {
    return inlineError("The Agent Console needs a connection", `${what} can't be used offline. The rest of the app still works.`, [button("Try again", retry, "btn btn-primary")]);
  }
  return inlineError(`Couldn't load ${what}`, "Check your connection and try again.", [button("Try again", retry, "btn btn-primary")]);
}
