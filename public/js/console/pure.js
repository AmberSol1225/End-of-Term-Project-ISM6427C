// public/js/console/pure.js — pure helpers with no DOM and no imports, so Node can unit-test them.

/**
 * The server wants messages that alternate user/assistant, start with user and end with user (validateChatBody).
 * Our on-screen history can break that (a failed reply, a job with no text), so normalise it before every send:
 * join consecutive turns of one role, drop empties, drop a leading assistant turn and a trailing assistant turn.
 */
export function buildWire(turns) {
  const out = [];
  for (const t of turns) {
    const content = String(t && t.content ? t.content : "").trim();
    if (!content || !t || (t.role !== "user" && t.role !== "assistant")) continue;
    const last = out[out.length - 1];
    if (last && last.role === t.role) last.content += `\n\n${content}`;
    else out.push({ role: t.role, content });
  }
  while (out.length && out[0].role !== "user") out.shift();
  while (out.length && out[out.length - 1].role !== "user") out.pop();
  return out;
}

/** Index just after the last finished sentence or paragraph in `text` (0 if none). A sentence ends at . ! ? followed by whitespace. */
export function lastBoundary(text) {
  let end = 0;
  const re = /[.!?]["')\]]?(?=\s)|\n\n/g;
  let m;
  while ((m = re.exec(text))) end = m.index + m[0].length;
  return end;
}

/**
 * Parse the server's unified diff (netlify/lib/diff.ts) into lines for display.
 * Returns [{kind: "hunk"|"add"|"del"|"ctx", text}]. The two header lines (--- and +++) are skipped, and only those:
 * a body line that happens to start with "--- " is a removed line whose text starts with "-- ".
 */
export function parseUnifiedDiff(diff) {
  if (typeof diff !== "string" || diff === "") return [];
  const lines = diff.replace(/\r\n/g, "\n").split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  let i = 0;
  if (lines[0] && lines[0].startsWith("--- ")) i++;
  if (lines[1] && lines[1].startsWith("+++ ") && i === 1) i++;
  const out = [];
  for (; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith("@@")) out.push({ kind: "hunk", text: line });
    else if (line.startsWith("+")) out.push({ kind: "add", text: line.slice(1) });
    else if (line.startsWith("-")) out.push({ kind: "del", text: line.slice(1) });
    else out.push({ kind: "ctx", text: line.startsWith(" ") ? line.slice(1) : line });
  }
  return out;
}

/** Short commit id for display. */
export const shortSha = (sha) => (typeof sha === "string" && /^[0-9a-f]{7,64}$/i.test(sha) ? sha.slice(0, 7) : "");
