// Register the service worker, show our Install button on Chromium,
// and the Add to Home Screen help on iOS when not already installed.
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js");

const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
if (isIOS && !standalone) document.getElementById("ios-help").classList.add("is-ios");

let deferredPrompt = null;
const button = document.getElementById("install");
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredPrompt = e;
  button.hidden = false;
});
button.addEventListener("click", async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;      // can only be used once
  button.hidden = true;
});
window.addEventListener("appinstalled", () => { button.hidden = true; });
