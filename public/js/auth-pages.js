// public/js/auth-pages.js — page logic for /auth/*.html (Wren, docs/ux/flows-and-copy.md §10).
// No inline script anywhere (CSP script-src 'self'). All supabase-js work goes through ./auth.js.
// Every string shown comes from this file or the HTML; Supabase messages are never rendered.
// Nothing here logs, stores or displays a password, token, code, setup key or QR code.

import {
  ROUTES,
  classify,
  cleanAuthParamsFromUrl,
  destinationFor,
  exchangeCode,
  getClient,
  getMe,
  getSession,
  mfaEnroll,
  mfaStatus,
  mfaVerify,
  readAuthParams,
  resetPasswordForEmail,
  setAfterMfa,
  setFlash,
  signInWithGoogle,
  signInWithPassword,
  signOut,
  signOutAndGoHome,
  signUp,
  takeAfterMfa,
  updatePassword,
  verifyEmailLink,
} from "./auth.js";

const MIN_PASSWORD = 12; // security D-c; the lead sets the same minimum in the Supabase Dashboard
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

// ---------------------------------------------------------------------------------------------
// Copy for summaries (exact text from Wren §10; a few field hints marked "Mira" are mine, for Wren to check)
const COPY = {
  bad_credentials: { title: "That email and password don't match", message: "Check them and try again. If you just signed up, confirm your email first.", action: "forgot" },
  rate_limited: { title: "Too many tries", message: "Wait a few minutes and try again." },
  unavailable: { title: "Sign-in isn't available", message: "Try again in a minute.", action: "retry" },
  config_missing: { title: "Sign-in isn't available", message: "Try again in a minute.", action: "retry" },
  auth_unavailable: { title: "Sign-in isn't available", message: "Try again in a minute.", action: "retry" },
  offline: { title: "You're offline", message: "Sign-in needs a connection.", action: "retry" },
  email_rate_limited: { title: "Too many emails sent", message: "Wait an hour and try again." },
  forgot_rate_limited: { title: "Please wait a minute", message: "You can ask for another link in 60 seconds." },
  no_profile: { title: "Your account isn't set up yet", message: "Ask the project lead.", action: "sign-out" },
  bad_code: { title: "That code didn't work", message: "Codes change often. Check the time on your phone and try the next code." },
  enrol_failed: { title: "Couldn't set up the authenticator", message: "Start again.", action: "retry" },
  insufficient_aal: { title: "One more step", message: "Confirm your sign-in with your authenticator app.", action: "enter-code" },
};
const FIELD = {
  email_missing: "Enter your email address, like name@example.com.", // Wren §14.1 g (also shown for a malformed address)
  password_missing: "Enter your password.", // Mira
  weak: "Use at least 12 characters.",
  mismatch: "The two passwords don't match.",
  same: "Choose a password you haven't used here before.",
  code: "Enter the six digits from your app.", // Mira
};

// ---------------------------------------------------------------------------------------------
// View, status, summary and field helpers
function showView(name, { focus = true } = {}) {
  let shown = null;
  for (const v of $$("[data-view]")) {
    const on = v.dataset.view === name;
    v.hidden = !on;
    if (on) shown = v;
  }
  const h1 = shown && $("h1", shown);
  if (h1) {
    // data-title keeps personal data (the email in "You're signed in as …") out of the tab title and history.
    document.title = `${shown.dataset.title || h1.textContent.trim()} · SoFlo Plates`;
    if (focus) h1.focus();
  }
  return shown;
}

const activeView = () => $$("[data-view]").find((v) => !v.hidden) ?? document;

function setStatus(text, root = activeView()) {
  const el = $('[data-role="status"]', root);
  if (el) el.textContent = text;
}

function clearSummary(root = activeView()) {
  const box = $('[data-role="error-summary"]', root);
  if (!box) return;
  box.hidden = true;
  $('[data-role="error-title"]', box).textContent = "";
  $('[data-role="error-message"]', box).textContent = "";
  $('[data-role="error-actions"]', box).replaceChildren();
}

function actionNode(kind) {
  const link = (text, href) => Object.assign(document.createElement("a"), { className: "link link-block", href, textContent: text });
  const button = (text, onClick) => {
    const b = Object.assign(document.createElement("button"), { type: "button", className: "btn btn-secondary", textContent: text });
    b.addEventListener("click", onClick);
    return b;
  };
  switch (kind) {
    case "forgot":
      return link("Forgot your password?", ROUTES.forgot);
    case "retry": {
      const b = button("Try again", () => window.location.reload());
      if (navigator.onLine === false) b.disabled = true;
      return b;
    }
    case "sign-out":
      return button("Sign out", () => signOutAndGoHome("local"));
    case "enter-code":
      return button("Enter code", () => {
        setAfterMfa("reset");
        window.location.assign(ROUTES.mfa);
      });
    default:
      return null;
  }
}

/** Show the error summary for a fixed code and move focus to it (Wren §10.1). */
function showSummary(code, root = activeView(), { focus = true } = {}) {
  const copy = COPY[code] ?? COPY.unavailable;
  const box = $('[data-role="error-summary"]', root);
  if (!box) return;
  $('[data-role="error-title"]', box).textContent = copy.title;
  $('[data-role="error-message"]', box).textContent = copy.message;
  const actions = $('[data-role="error-actions"]', box);
  actions.replaceChildren();
  const node = copy.action && actionNode(copy.action);
  if (node) actions.append(node);
  box.hidden = false;
  // Unfocused (offline, failure on load): the box itself is not read out, so mirror it in the status region (Wren §14.2).
  if (focus) box.focus();
  else setStatus(`${copy.title}. ${copy.message}`, root);
}

function setFieldError(input, text) {
  const err = document.getElementById(`${input.id}-error`);
  if (text) {
    input.setAttribute("aria-invalid", "true");
    if (err) {
      err.textContent = text;
      err.hidden = false;
    }
  } else {
    input.removeAttribute("aria-invalid");
    if (err) {
      err.textContent = "";
      err.hidden = true;
    }
  }
}

function clearFieldErrors(form) {
  for (const input of $$("input", form)) setFieldError(input, "");
}

/** Busy state: disabled submit with the busy label, aria-busy on the form, and the label announced (Wren §10.1, §14.2). */
function setBusy(form, busy) {
  const btn = $('button[type="submit"]', form);
  if (!btn) return;
  if (!btn.dataset.labelIdle) btn.dataset.labelIdle = btn.textContent;
  btn.disabled = busy || navigator.onLine === false;
  btn.textContent = busy ? btn.dataset.labelBusy || btn.dataset.labelIdle : btn.dataset.labelIdle;
  if (busy) form.setAttribute("aria-busy", "true");
  else form.removeAttribute("aria-busy");
  // A changed button label is usually not read out; the status region is.
  setStatus(busy ? btn.dataset.labelBusy || "" : "", form.closest("[data-view]") ?? activeView());
}

function enableForms(root = document) {
  for (const b of $$('form button[type="submit"], [data-action="google"]', root)) b.disabled = navigator.onLine === false;
}

/** Offline: submit disabled, reason visible; back online: re-enabled (Wren §10.2). */
function watchConnection() {
  const update = () => {
    const root = activeView();
    if (navigator.onLine === false) {
      showSummary("offline", root, { focus: false });
      for (const b of $$('button[type="submit"], [data-action="google"]', root)) b.disabled = true;
    } else {
      const box = $('[data-role="error-summary"]', root);
      if (box && $('[data-role="error-title"]', box).textContent === COPY.offline.title) {
        clearSummary(root);
        setStatus("", root);
      }
      enableForms(root);
    }
  };
  window.addEventListener("online", update);
  window.addEventListener("offline", update);
  if (navigator.onLine === false) update();
}

function wirePasswordToggles() {
  for (const btn of $$("[data-toggle-password]")) {
    btn.addEventListener("click", () => {
      const show = btn.getAttribute("aria-pressed") !== "true";
      btn.setAttribute("aria-pressed", String(show));
      for (const id of btn.dataset.togglePassword.split(/\s+/)) {
        const input = document.getElementById(id);
        if (input) input.type = show ? "text" : "password";
      }
    });
  }
}

const emailOk = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

/** Start the client and report "Getting ready" while it loads. Returns false and shows the summary on failure. */
async function ready() {
  try {
    await getClient();
    setStatus("");
    enableForms();
    return true;
  } catch (e) {
    setStatus("");
    showSummary(classify(e) ?? "unavailable", activeView(), { focus: false });
    return false;
  }
}

/** After any sign-in: /api/me decides console, the authenticator step, or home (Wren §0.2.4). */
async function goAfterSignIn() {
  const r = await getMe();
  if (!r.ok) return r.code;
  const dest = destinationFor(r.me);
  if (dest === ROUTES.home) setFlash("signed_in");
  window.location.replace(dest);
  return null;
}

function startCountdown(root, seconds, onDone) {
  const text = $('[data-role="countdown"]', root);
  const live = $('[data-role="status"]', root);
  let left = seconds;
  const line = (n) => `You can ask for another link in ${n} seconds.`;
  if (text) {
    text.hidden = false;
    text.textContent = line(left);
  }
  const t = setInterval(() => {
    left -= 1;
    if (text) text.textContent = line(left);
    if (live && (left === 30 || left === 5)) live.textContent = line(left); // announced politely at 30 s and 5 s only
    if (left <= 0) {
      clearInterval(t);
      if (text) text.hidden = true;
      if (live) live.textContent = "";
      onDone();
    }
  }, 1000);
}

// ---------------------------------------------------------------------------------------------
// Pages
async function loginPage() {
  const form = $('[data-form="login"]');
  if (window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true) {
    $('[data-role="standalone-hint"]').hidden = false;
  }
  $('[data-view="signed-in"] [data-action="sign-out"]').addEventListener("click", () => signOutAndGoHome("local"));
  if (!(await ready())) return;

  // Already signed in: skip the form.
  if (await getSession()) {
    const r = await getMe();
    if (r.ok) {
      $('[data-role="email"]').textContent = r.me.email ?? "";
      showView("signed-in");
      return;
    }
  }

  $('[data-action="google"]').addEventListener("click", async (ev) => {
    clearSummary();
    ev.currentTarget.disabled = true;
    const code = await signInWithGoogle(); // navigates away on success
    if (code) {
      ev.currentTarget.disabled = false;
      showSummary(code === "bad_credentials" ? "unavailable" : code);
    }
  });

  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    clearSummary();
    clearFieldErrors(form);
    const email = form.email.value.trim();
    const password = form.password.value;
    let first = null;
    if (!emailOk(email)) {
      setFieldError(form.email, FIELD.email_missing);
      first ??= form.email;
    }
    if (!password) {
      setFieldError(form.password, FIELD.password_missing);
      first ??= form.password;
    }
    if (first) return first.focus();
    if (navigator.onLine === false) return showSummary("offline");

    setBusy(form, true);
    const code = await signInWithPassword(email, password);
    if (code) {
      setBusy(form, false);
      return showSummary(code === "failed" || code === "neutral" ? "bad_credentials" : code);
    }
    const meCode = await goAfterSignIn();
    if (meCode) {
      setBusy(form, false);
      showSummary(meCode === "no_profile" ? "no_profile" : "unavailable");
    }
  });
}

async function registerPage() {
  const form = $('[data-form="register"]');
  if (!(await ready())) return;
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    clearSummary();
    clearFieldErrors(form);
    const email = form.email.value.trim();
    const password = form.password.value;
    let first = null;
    if (!emailOk(email)) {
      setFieldError(form.email, FIELD.email_missing);
      first ??= form.email;
    }
    if (password.length < MIN_PASSWORD) {
      setFieldError(form.password, FIELD.weak);
      first ??= form.password;
    }
    if (first) return first.focus();
    if (navigator.onLine === false) return showSummary("offline");

    setBusy(form, true);
    const code = await signUp(email, password);
    setBusy(form, false);
    form.password.value = "";
    if (!code || code === "neutral") return showView("done"); // same screen whether or not the address exists
    if (code === "signup_disabled") return showView("closed");
    if (code === "weak_password") {
      setFieldError(form.password, FIELD.weak);
      return form.password.focus();
    }
    if (code === "email_rate_limited" || code === "rate_limited" || code === "offline" || code === "unavailable" || code === "config_missing") {
      return showSummary(code);
    }
    return showView("done"); // any other answer: stay neutral
  });
}

async function forgotPage() {
  const form = $('[data-form="forgot"]');
  const done = $('[data-view="done"]');
  const resend = $('[data-action="resend"]', done);
  let lastEmail = "";
  if (!(await ready())) return;

  const send = async (email) => {
    const code = await resetPasswordForEmail(email);
    if (code === "rate_limited" || code === "email_rate_limited") return "forgot_rate_limited";
    if (code === "offline" || code === "unavailable" || code === "config_missing") return code;
    return null; // anything else stays neutral (no account, unconfirmed…)
  };
  const lockResend = () => {
    resend.disabled = true;
    startCountdown(done, 60, () => {
      resend.disabled = navigator.onLine === false;
    });
  };

  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    clearSummary();
    clearFieldErrors(form);
    const email = form.email.value.trim();
    if (!emailOk(email)) {
      setFieldError(form.email, FIELD.email_missing);
      return form.email.focus();
    }
    if (navigator.onLine === false) return showSummary("offline");
    setBusy(form, true);
    const code = await send(email);
    setBusy(form, false);
    if (code === "forgot_rate_limited") {
      showSummary(code);
      const btn = $('button[type="submit"]', form);
      btn.disabled = true;
      return startCountdown($('[data-view="form"]'), 60, () => {
        btn.disabled = navigator.onLine === false;
      });
    }
    if (code) return showSummary(code);
    lastEmail = email;
    showView("done");
    lockResend();
  });

  resend.addEventListener("click", async () => {
    if (!lastEmail) return;
    resend.disabled = true;
    const code = await send(lastEmail);
    setStatus(code ? COPY[code]?.title ?? COPY.unavailable.title : "If that address has an account, we sent another link.", done); // Wren §14.1 g: neutral
    lockResend();
  });
}

async function resetPage() {
  const form = $('[data-form="reset"]');
  const params = readAuthParams();
  cleanAuthParamsFromUrl(); // one-time values leave the address bar at once; kept only in memory
  const afterMfa = takeAfterMfa() === "reset";
  if (!(await ready())) return;

  // Accept: a PKCE ?code= that supabase-js marks as recovery, a token_hash link of type recovery or invite,
  // or a return from the authenticator step for a reset already in progress (session must be aal2 then).
  let allowed = false;
  if (params.hasError) allowed = false;
  else if (params.tokenHash) allowed = !(await verifyEmailLink(params.tokenHash, params.type, ["recovery", "invite"]));
  else if (params.code) {
    const r = await exchangeCode(params.code);
    allowed = !r.error && r.recovery;
  } else if (afterMfa && (await getSession())) {
    const s = await mfaStatus().catch(() => null);
    allowed = s?.currentLevel === "aal2";
  }
  if (!allowed) return showView("failed");
  setStatus("");

  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    clearSummary();
    clearFieldErrors(form);
    const pw = form["new-password"];
    const again = form["confirm-password"];
    if (pw.value.length < MIN_PASSWORD) {
      setFieldError(pw, FIELD.weak);
      return pw.focus();
    }
    if (pw.value !== again.value) {
      setFieldError(again, FIELD.mismatch);
      return again.focus();
    }
    if (navigator.onLine === false) return showSummary("offline");
    setBusy(form, true);
    const code = await updatePassword(pw.value);
    setBusy(form, false);
    if (code === "same_password") {
      setFieldError(pw, FIELD.same);
      return pw.focus();
    }
    if (code === "weak_password") {
      setFieldError(pw, FIELD.weak);
      return pw.focus();
    }
    if (code === "insufficient_aal") return showSummary("insufficient_aal");
    if (code) return showSummary(code === "rate_limited" || code === "offline" ? code : "unavailable");

    pw.value = "";
    again.value = "";
    await signOut("others"); // end every other session after a password change
    const r = await getMe();
    const dest = r.ok ? destinationFor(r.me) : ROUTES.home;
    if (dest === ROUTES.home) setFlash("signed_in");
    $('[data-view="done"] [data-role="continue"]').href = dest;
    showView("done");
  });
}

async function callbackPage() {
  const params = readAuthParams();
  cleanAuthParamsFromUrl(); // remove ?code= / token_hash / error from the address immediately
  if (params.hasError) {
    // Google returns error=access_denied when the person cancels (OAuth 2.0, RFC 6749 §4.1.2.1).
    return showView(params.error === "access_denied" ? "cancelled" : "failed");
  }
  if (!params.code && !params.tokenHash) return window.location.replace(ROUTES.login);

  try {
    await getClient();
  } catch {
    return showView("failed");
  }
  let viaEmail = false;
  if (params.tokenHash) {
    viaEmail = true;
    if (await verifyEmailLink(params.tokenHash, params.type, ["email", "signup"])) return showView("failed");
  } else {
    const r = await exchangeCode(params.code);
    if (r.error) return showView("failed");
    if (r.recovery) return window.location.replace(ROUTES.reset); // a recovery code belongs on the reset page
  }
  setStatus("One moment…");

  const r = await getMe();
  const dest = r.ok ? destinationFor(r.me) : ROUTES.home;
  if (dest === ROUTES.home) setFlash("signed_in");
  for (const a of $$('[data-role="continue"]')) a.href = dest;
  // Visible fallback if no navigation happened within 3 s (Wren §10.6).
  setTimeout(() => {
    if (viaEmail) showView("confirmed");
    else $('[data-role="continue-wrap"]').hidden = false;
  }, 3000);
  window.location.replace(dest);
}

async function mfaPage() {
  if (!(await ready())) return;
  if (!(await getSession())) return window.location.replace(ROUTES.login);

  const finish = async () => {
    if (takeAfterMfa() === "reset") {
      setAfterMfa("reset"); // reset.html reads and clears it
      return window.location.replace(ROUTES.reset);
    }
    const r = await getMe();
    window.location.replace(r.ok ? destinationFor(r.me) : ROUTES.console);
  };

  let status;
  try {
    status = await mfaStatus();
  } catch (e) {
    return showSummary(classify(e) ?? "unavailable", activeView(), { focus: false });
  }
  if (status.currentLevel === "aal2") return finish();

  const wireCodeForm = (form, input, factorId) => {
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const view = activeView();
      clearSummary(view);
      setFieldError(input, "");
      const code = input.value.replace(/\s+/g, "");
      if (!/^[0-9]{6}$/.test(code)) {
        setFieldError(input, FIELD.code);
        return input.focus();
      }
      if (navigator.onLine === false) return showSummary("offline", view);
      setBusy(form, true);
      const err = await mfaVerify(factorId(), code);
      if (!err) return finish();
      setBusy(form, false);
      input.value = "";
      if (err === "bad_code") input.setAttribute("aria-invalid", "true");
      showSummary(err === "bad_code" || err === "rate_limited" || err === "offline" ? err : "unavailable", view);
    });
  };

  if (status.verifiedFactorId) {
    const view = showView("challenge");
    $('[data-action="sign-out"]', view).addEventListener("click", () => signOutAndGoHome("local"));
    wireCodeForm($('[data-form="mfa-challenge"]', view), $("#challenge-code", view), () => status.verifiedFactorId);
    return;
  }

  // Enrol: no verified authenticator yet. Stale unverified TOTP factors are removed first.
  const view = showView("enrol");
  $('[data-action="sign-out"]', view).addEventListener("click", () => signOutAndGoHome("local")); // a way out (Wren §14.2)
  const qrStep = $('[data-role="qr-step"]', view);
  qrStep.hidden = true; // Step 1 shows only once there is a QR code to scan (Wren §14.2)
  let enrolled;
  try {
    enrolled = await mfaEnroll(status.unverifiedIds);
  } catch (e) {
    const c = e?.code;
    $('[data-form="mfa-enrol"] button[type="submit"]', view).disabled = true;
    return showSummary(c === "offline" || c === "rate_limited" ? c : "enrol_failed", view);
  }
  const img = $('[data-role="qr"]', view);
  if (enrolled.qrDataUrl) {
    img.src = enrolled.qrDataUrl; // data:image/svg+xml from Supabase; CSP img-src allows data:
    img.hidden = false;
    qrStep.hidden = false;
  }
  $('[data-role="secret"]', view).textContent = (enrolled.secret.match(/.{1,4}/g) ?? []).join(" ");
  $('[data-action="copy-key"]', view).addEventListener("click", async () => {
    const out = $('[data-role="copy-status"]', view);
    try {
      await navigator.clipboard.writeText(enrolled.secret);
      out.textContent = "Key copied";
    } catch {
      out.textContent = "Select the key and copy it."; // Mira
    }
  });
  wireCodeForm($('[data-form="mfa-enrol"]', view), $("#code", view), () => enrolled.factorId);
}

// ---------------------------------------------------------------------------------------------
const PAGES = { login: loginPage, register: registerPage, forgot: forgotPage, reset: resetPage, callback: callbackPage, mfa: mfaPage };

function start() {
  wirePasswordToggles();
  watchConnection();
  const run = PAGES[document.body.dataset.page];
  if (run) {
    run().catch(() => showSummary("unavailable", activeView(), { focus: false }));
  }
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
else start();
