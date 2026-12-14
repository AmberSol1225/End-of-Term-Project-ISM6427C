// Install UI: Android/desktop Install button (declarative-free, feature-detected) and the iOS
// "Add to Home Screen" help sheet. ES module, no inline script (CSP).
//
//   import { init } from "/js/install.js";
//   const install = init(document.getElementById("install-btn"), document.getElementById("ios-install-sheet"));
//   // after the user's first saved recipe (a moment of value), never on first load:
//   install.maybeShowIosSheet();
//
// Markup hooks:
//   buttonEl : <button hidden>Install app</button>. Starts hidden; init() un-hides it when an install
//              path exists (Chromium prompt) or on iOS (where a click opens the help sheet).
//   sheetEl  : preferably a <dialog> containing the steps ("Tap Share, then Add to Home Screen") and a
//              close control marked data-install-close. A non-dialog element works too (role="dialog"
//              aria-modal="true"); it gets the `hidden` attribute toggled and Escape closes it.
// Sources: docs/02-pwa-installability.md 2.2, knowledge/mobile-pwa-expert/docs/03-install-prompt-apis.md.

const STORE_KEY = "install-help-shown-at";
const COOLDOWN_MS = 14 * 24 * 60 * 60 * 1000;

export function isStandalone() {
  return (typeof matchMedia === "function" && matchMedia("(display-mode: standalone)").matches) ||
    navigator.standalone === true;
}

/** iPhone/iPod/iPad (iPadOS 13+ reports as Mac with touch). Same help applies to Chrome/Edge/Firefox on iOS 16.4+. */
export function isIOS() {
  const ua = navigator.userAgent || "";
  return /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function lastShown() {
  try { return Number(localStorage.getItem(STORE_KEY)) || 0; } catch { return 0; }
}
function markShown() {
  try { localStorage.setItem(STORE_KEY, String(Date.now())); } catch { /* private mode: fine */ }
}

export function init(buttonEl, sheetEl, options = {}) {
  const cooldown = options.cooldownMs ?? COOLDOWN_MS;
  let deferredPrompt = null;
  let opener = null;
  const cleanups = [];
  const listen = (target, type, fn) => { target.addEventListener(type, fn); cleanups.push(() => target.removeEventListener(type, fn)); };

  const ios = isIOS();
  const hasNativeInstall = typeof navigator.install === "function"; // newer API; unverified support, feature-detected

  const setButton = (visible) => { if (buttonEl) buttonEl.hidden = !visible || isStandalone(); };

  // ---- iOS help sheet ----
  const isDialog = sheetEl && typeof sheetEl.showModal === "function";
  function openSheet() {
    if (!sheetEl || isStandalone()) return false;
    opener = document.activeElement;
    if (isDialog) { if (!sheetEl.open) sheetEl.showModal(); } else sheetEl.hidden = false;
    const target = sheetEl.querySelector("[data-install-close]") || sheetEl;
    if (target.focus) { if (target === sheetEl) sheetEl.tabIndex = -1; target.focus(); }
    return true;
  }
  function closeSheet() {
    if (!sheetEl) return;
    if (isDialog) { if (sheetEl.open) sheetEl.close(); } else sheetEl.hidden = true;
    if (opener && opener.focus) opener.focus();
    opener = null;
  }
  if (sheetEl) {
    if (!isDialog) sheetEl.hidden = true;
    sheetEl.querySelectorAll("[data-install-close]").forEach((b) => listen(b, "click", closeSheet));
    if (!isDialog) listen(sheetEl, "keydown", (e) => { if (e.key === "Escape") closeSheet(); });
    else listen(sheetEl, "close", () => { if (opener && opener.focus) opener.focus(); opener = null; });
  }

  /** Show the iOS sheet only on iOS, only when not standalone, at most once per 14 days. */
  function maybeShowIosSheet() {
    if (!ios || isStandalone() || !sheetEl) return false;
    if (Date.now() - lastShown() < cooldown) return false;
    if (openSheet()) { markShown(); return true; }
    return false;
  }

  // ---- Chromium / Android / desktop ----
  if (!isStandalone()) {
    if (ios) {
      setButton(true); // click opens the help sheet; user-initiated, so it ignores the 14-day limit
    } else if (hasNativeInstall) {
      setButton(true);
    }
  }
  listen(window, "beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e;
    setButton(true);
  });
  listen(window, "appinstalled", () => { deferredPrompt = null; setButton(false); closeSheet(); });
  if (typeof matchMedia === "function") {
    const mq = matchMedia("(display-mode: standalone)");
    listen(mq, "change", () => { if (mq.matches) setButton(false); });
  }

  async function onButtonClick() {
    if (ios) { openSheet(); markShown(); return; }
    if (deferredPrompt) {
      const evt = deferredPrompt;
      deferredPrompt = null; // can only be used once
      evt.prompt();
      try { await evt.userChoice; } catch { /* ignore */ }
      setButton(false);
      return;
    }
    if (hasNativeInstall) {
      try { await navigator.install(); } catch { /* user dismissed or unsupported here */ }
    }
  }
  if (buttonEl) listen(buttonEl, "click", onButtonClick);

  return {
    isIOS: ios,
    isStandalone,
    maybeShowIosSheet,
    showSheet: openSheet,
    closeSheet,
    destroy() { cleanups.forEach((fn) => fn()); cleanups.length = 0; },
  };
}
