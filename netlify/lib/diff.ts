// Small unified line diff for the proposal view (no dependency).
// LCS on the changed middle (common prefix/suffix trimmed first). If the middle is
// too large for the LCS table, the whole middle is shown as removed + added, which
// is still a correct (if less compact) diff.

export type DiffOp = { type: " " | "-" | "+"; text: string; oldNo: number; newNo: number };
export type FileDiff = { diff: string; added: number; removed: number };

const CONTEXT = 3;
const MAX_LCS_CELLS = 4_000_000; // ~16 MB of Uint32, well inside 1024 MB

export function splitLines(text: string | null): string[] {
  if (text === null || text === "") return [];
  const lines = text.split("\n");
  if (lines[lines.length - 1] === "") lines.pop(); // trailing newline is not a line
  return lines.map((l) => (l.endsWith("\r") ? l.slice(0, -1) : l));
}

/** Line-level edit script from `a` to `b`. Line numbers are 1-based (0 = n/a). */
export function diffLines(a: string[], b: string[]): DiffOp[] {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const ops: DiffOp[] = [];
  for (let i = 0; i < start; i++) ops.push({ type: " ", text: a[i], oldNo: i + 1, newNo: i + 1 });

  const n = endA - start;
  const m = endB - start;
  if (n > 0 && m > 0 && n * m <= MAX_LCS_CELLS) {
    // lcs[i][j] = LCS length of a[start+i..endA) and b[start+j..endB)
    const w = m + 1;
    const lcs = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        lcs[i * w + j] =
          a[start + i] === b[start + j]
            ? lcs[(i + 1) * w + j + 1] + 1
            : Math.max(lcs[(i + 1) * w + j], lcs[i * w + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && a[start + i] === b[start + j]) {
        ops.push({ type: " ", text: a[start + i], oldNo: start + i + 1, newNo: start + j + 1 });
        i++;
        j++;
      } else if (i < n && (j === m || lcs[(i + 1) * w + j] >= lcs[i * w + j + 1])) {
        // removals before additions on a tie, like git
        ops.push({ type: "-", text: a[start + i], oldNo: start + i + 1, newNo: 0 });
        i++;
      } else {
        ops.push({ type: "+", text: b[start + j], oldNo: 0, newNo: start + j + 1 });
        j++;
      }
    }
  } else {
    for (let i = start; i < endA; i++) ops.push({ type: "-", text: a[i], oldNo: i + 1, newNo: 0 });
    for (let j = start; j < endB; j++) ops.push({ type: "+", text: b[j], oldNo: 0, newNo: j + 1 });
  }
  for (let k = 0; endA + k < a.length; k++) {
    ops.push({ type: " ", text: a[endA + k], oldNo: endA + k + 1, newNo: endB + k + 1 });
  }
  return ops;
}

/**
 * Unified diff (git style, 3 lines of context) between `before` and `after`.
 * `null` means the file does not exist on that side (added or deleted file).
 */
export function unifiedDiff(path: string, before: string | null, after: string | null): FileDiff {
  const a = splitLines(before);
  const b = splitLines(after);
  const ops = diffLines(a, b);
  const added = ops.filter((o) => o.type === "+").length;
  const removed = ops.filter((o) => o.type === "-").length;
  if (added === 0 && removed === 0) return { diff: "", added, removed };

  const out: string[] = [
    `--- ${before === null ? "/dev/null" : `a/${path}`}`,
    `+++ ${after === null ? "/dev/null" : `b/${path}`}`,
  ];
  const changed = ops.map((o, k) => (o.type !== " " ? k : -1)).filter((k) => k >= 0);
  let h = 0;
  while (h < changed.length) {
    // grow one hunk while the gap between changes is <= 2 * CONTEXT
    let last = h;
    while (last + 1 < changed.length && changed[last + 1] - changed[last] <= 2 * CONTEXT) last++;
    const from = Math.max(0, changed[h] - CONTEXT);
    const to = Math.min(ops.length - 1, changed[last] + CONTEXT);
    const slice = ops.slice(from, to + 1);
    const oldLen = slice.filter((o) => o.type !== "+").length;
    const newLen = slice.filter((o) => o.type !== "-").length;
    // line before the hunk = number of old/new lines that precede it
    const oldBefore = ops.slice(0, from).filter((o) => o.type !== "+").length;
    const newBefore = ops.slice(0, from).filter((o) => o.type !== "-").length;
    const oldStart = oldLen === 0 ? oldBefore : oldBefore + 1;
    const newStart = newLen === 0 ? newBefore : newBefore + 1;
    out.push(`@@ -${oldStart},${oldLen} +${newStart},${newLen} @@`);
    for (const o of slice) out.push(o.type + o.text);
    h = last + 1;
  }
  return { diff: out.join("\n") + "\n", added, removed };
}
