// Tiny DOM helpers. Everything untrusted goes in through textContent / createTextNode, never innerHTML.

/** Return the URL only when it is https (or a same-site path). Anything else becomes null. */
export function safeUrl(value) {
  if (typeof value !== "string") return null;
  const s = value.trim();
  if (s.startsWith("/") && !s.startsWith("//")) return s;
  try {
    const u = new URL(s);
    return u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

/**
 * h("a", { class: "link", href: "/x", on: { click } }, "text", childNode)
 * String children become text nodes. null/false children are skipped.
 */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === "class") el.className = value;
    else if (key === "text") el.textContent = value;
    else if (key === "on") for (const [type, fn] of Object.entries(value)) el.addEventListener(type, fn);
    else if (key === "href" || key === "src") {
      const safe = safeUrl(value);
      if (safe) el.setAttribute(key, safe);
    } else el.setAttribute(key, value === true ? "" : String(value));
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

/** Fold accents and case so "Lechon" finds "Lechón". */
export function fold(s) {
  return String(s || "").normalize("NFD").replace(/\p{M}+/gu, "").toLowerCase();
}

/** "2026-12-16" -> "Wed, Dec 16" (short) / "Wednesday, December 16" (long). Pure date, no time zone drift. */
export function formatDay(iso, long = false) {
  const d = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC", weekday: long ? "long" : "short", month: long ? "long" : "short", day: "numeric",
  }).format(d);
}

export function debounce(fn, ms) {
  let t;
  const wrapped = (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
  wrapped.cancel = () => clearTimeout(t);
  return wrapped;
}
