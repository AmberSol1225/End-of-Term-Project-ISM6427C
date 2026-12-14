// Static pages (How it works, Resources, Guide): the header turns to glass once the page scrolls. Nothing else needs JS.
const header = document.querySelector(".site-header");
if (header) {
  const onScroll = () => header.classList.toggle("is-scrolled", window.scrollY > 8);
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();
}

// Resources page: say so when the links can't open.
const offlineNote = document.getElementById("offline-links");
if (offlineNote) {
  const sync = () => { offlineNote.hidden = navigator.onLine; };
  window.addEventListener("online", sync);
  window.addEventListener("offline", sync);
  sync();
}
