// Allow-list renderer for chat replies: paragraphs, **bold**, `code`, "- " lists. DOM nodes only.
// Never innerHTML (docs/01-safe-dom-rendering.md).
export function renderReply(text, doc = document) {
  const frag = doc.createDocumentFragment();
  for (const block of text.split(/\n{2,}/)) {
    const lines = block.split("\n");
    if (lines.every((l) => l.startsWith("- "))) {
      const ul = doc.createElement("ul");
      for (const l of lines) { const li = doc.createElement("li"); inline(l.slice(2), li, doc); ul.append(li); }
      frag.append(ul);
    } else { const p = doc.createElement("p"); inline(block, p, doc); frag.append(p); }
  }
  return frag;
}
function inline(s, parent, doc) {
  for (const part of s.split(/(\*\*[^*]+\*\*|`[^`]+`)/)) {
    if (!part) continue;
    if (part.startsWith("**") && part.endsWith("**")) { const b = doc.createElement("strong"); b.textContent = part.slice(2, -2); parent.append(b); }
    else if (part.startsWith("`") && part.endsWith("`")) { const c = doc.createElement("code"); c.textContent = part.slice(1, -1); parent.append(c); }
    else parent.append(doc.createTextNode(part));
  }
}
export function safeHttpsUrl(u) { try { const url = new URL(u); return url.protocol === "https:" ? url.href : null; } catch { return null; } }
