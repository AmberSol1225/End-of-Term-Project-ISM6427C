// Bootstrap: router, service worker, install button, update toast, offline banner.
// Everything here is same-origin ES modules (CSP script-src 'self'): no inline script anywhere.
import { addRoute, start } from "./router.js";
import { registerServiceWorker, onUpdateAvailable, applyUpdate } from "./sw-register.js";
import { init as initInstall } from "./install.js";
import { h } from "./dom.js";
import { icon } from "./icons.js";
import { toast } from "./ui.js";
import { homeView } from "./views/home.js";
import { restaurantsView } from "./views/restaurants.js";
import { restaurantView } from "./views/restaurant.js";
import { recipeView } from "./views/recipe.js";
import { searchView } from "./views/search.js";
import { savedView } from "./views/saved.js";
import { notFoundView } from "./views/notfound.js";

addRoute("/", homeView);
addRoute("/restaurants", restaurantsView);
addRoute("/restaurants/:slug", restaurantView);
addRoute("/recipe/:id", recipeView);
addRoute("/search", searchView);
addRoute("/saved", savedView);

// ---- header: glass once the page scrolls ----
const header = document.querySelector(".site-header");
const onScroll = () => header && header.classList.toggle("is-scrolled", window.scrollY > 8);
window.addEventListener("scroll", onScroll, { passive: true });
onScroll();

// ---- current tab / link ----
function sectionOf(path) {
  if (path === "/") return "home";
  if (path.startsWith("/restaurants")) return "restaurants";
  if (path.startsWith("/search")) return "search";
  if (path.startsWith("/saved")) return "saved";
  return null;
}
function markCurrent(path) {
  const section = sectionOf(path);
  document.querySelectorAll("[data-nav]").forEach((a) => {
    if (a.dataset.nav === section) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
  const q = document.querySelector('form[role="search"] input[name="q"]');
  if (q && section !== "search") q.value = "";
}

// ---- offline banner (role=status region always present; the alert appears and disappears) ----
const bannerRegion = document.getElementById("offline-region");
function paintOnline() {
  if (!bannerRegion) return;
  if (navigator.onLine) bannerRegion.replaceChildren();
  else bannerRegion.replaceChildren(h("p", { class: "alert alert-info offline-banner" }, icon("wifiOff"), "You're offline. Showing saved data."));
}
window.addEventListener("online", paintOnline);
window.addEventListener("offline", paintOnline);
paintOnline();

// ---- one-time messages left by the sign-in pages ----
function flash() {
  let v = null;
  try { v = sessionStorage.getItem("soflo-flash"); sessionStorage.removeItem("soflo-flash"); } catch { /* storage blocked */ }
  if (location.pathname !== "/") return;
  if (v === "signed_in") toast({ message: "Signed in." });
  else if (v === "signed_out") toast({ message: "Signed out." });
}

// ---- go ----
start({ root: document.getElementById("view"), notFound: notFoundView, onRender: markCurrent }).then(() => { markCurrent(location.pathname); flash(); });

registerServiceWorker();
let updateShown = false;
onUpdateAvailable(({ applyUpdate: apply }) => {
  if (updateShown) return;
  updateShown = true;
  toast({ message: "New version available", sticky: true, actions: [{ label: "Reload", onClick: apply || applyUpdate }, { label: "Later", onClick: () => {} }] });
});
initInstall(document.getElementById("install-btn"), document.getElementById("ios-install-sheet"));
