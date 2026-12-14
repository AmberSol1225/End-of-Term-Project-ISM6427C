import { describe, expect, it } from "vitest";
import { diffLines, splitLines, unifiedDiff } from "../../netlify/lib/diff.ts";

describe("console diff (netlify/lib/diff.ts)", () => {
  it("identical text has no hunks", () => {
    expect(unifiedDiff("docs/a.md", "a\nb\n", "a\nb\n")).toEqual({ diff: "", added: 0, removed: 0 });
  });

  it("a new file is all additions against /dev/null", () => {
    const d = unifiedDiff("docs/new.md", null, "one\ntwo\n");
    expect(d.added).toBe(2);
    expect(d.removed).toBe(0);
    expect(d.diff).toBe("--- /dev/null\n+++ b/docs/new.md\n@@ -0,0 +1,2 @@\n+one\n+two\n");
  });

  it("a deleted file is all removals against /dev/null", () => {
    const d = unifiedDiff("docs/old.md", "x\n", null);
    expect(d.diff).toBe("--- a/docs/old.md\n+++ /dev/null\n@@ -1,1 +0,0 @@\n-x\n");
  });

  it("a one-line change keeps 3 lines of context and correct hunk numbers", () => {
    const before = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"].join("\n") + "\n";
    const after = before.replace("6\n", "six\n");
    const d = unifiedDiff("tests/x.txt", before, after);
    expect(d).toMatchObject({ added: 1, removed: 1 });
    expect(d.diff.split("\n").slice(2, -1)).toEqual(["@@ -3,7 +3,7 @@", " 3", " 4", " 5", "-6", "+six", " 7", " 8", " 9"]);
  });

  it("changes far apart become two hunks", () => {
    const lines = Array.from({ length: 30 }, (_, i) => `l${i + 1}`);
    const after = [...lines];
    after[1] = "B";
    after[27] = "Z";
    const d = unifiedDiff("docs/a.md", lines.join("\n"), after.join("\n"));
    expect(d.diff.match(/^@@/gm)).toHaveLength(2);
    expect(d.diff).toContain("@@ -1,5 +1,5 @@");
    expect(d.diff).toContain("@@ -25,6 +25,6 @@");
  });

  it("the edit script replays to the new text (LCS path)", () => {
    const a = splitLines("a\nb\nc\nd\ne\nf\n");
    const b = splitLines("a\nx\nc\ne\nf\ny\n");
    const ops = diffLines(a, b);
    expect(ops.filter((o) => o.type !== "-").map((o) => o.text)).toEqual(b);
    expect(ops.filter((o) => o.type !== "+").map((o) => o.text)).toEqual(a);
  });

  it("CRLF and a missing final newline do not create fake changes", () => {
    expect(unifiedDiff("d.md", "a\r\nb\r\n", "a\nb").diff).toBe("");
  });
});
