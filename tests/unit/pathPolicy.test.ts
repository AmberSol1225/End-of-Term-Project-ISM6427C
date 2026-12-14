// Must-pass tests for the Agent Console proposal guardrail (security-expert). All fail closed.
// Sources: proposal-guardrails skill "Required tests", docs/05-testing-and-accessibility.md §5.2,
// docs/security-supabase-auth.md S20 and §6 D-a/D-b, CLAUDE.md allow-list and hard-deny list.
import { describe, expect, it } from "vitest";
import {
  MAX_BYTES,
  PROPOSAL,
  checkAgainstTree,
  checkChanges,
  normalisePath,
  type FileChange,
  type PolicyResult,
} from "../../netlify/lib/pathPolicy.ts";

const one = (path: string, content: string | null = "x"): PolicyResult => checkChanges([{ path, content }]);
const reasons = (r: PolicyResult) => (r.ok ? [] : r.errors.map((e) => `${e.path}: ${e.reason}`));
const join = (...parts: string[]) => parts.join(""); // fake secrets are assembled at runtime

function expectRejected(r: PolicyResult, match?: RegExp) {
  expect(r.ok).toBe(false);
  if (!r.ok) {
    expect(r.errors.length).toBeGreaterThan(0);
    for (const e of r.errors) expect(e.reason.length).toBeGreaterThan(10); // a clear message, not a code
    if (match) expect(reasons(r).join("\n")).toMatch(match);
  }
}

describe("allowed proposals pass", () => {
  it("accepts allow-listed paths and returns the changes", () => {
    const changes: FileChange[] = [
      { path: "data/restaurants.json", content: '{"restaurants":[]}' },
      { path: "docs/menu-notes.md", content: "# Notes\n" },
      { path: "public/css/app.css", content: ":root{--x:1}" },
      { path: "public/js/restaurants.js", content: "export const x = 1;\n" },
      { path: "public/index.html", content: '<!doctype html><script type="module" src="/js/app.js"></script>' },
      { path: "tests/unit/scoring.test.ts", content: "it('x', () => {});" },
      { path: "docs/old-notes.md", content: null },
    ];
    const r = checkChanges(changes);
    expect(reasons(r)).toEqual([]);
    expect(r).toEqual({ ok: true, changes });
  });
  it("accepts exactly 10 files and a file of exactly 100 KB", () => {
    const ten = Array.from({ length: 10 }, (_, i) => ({ path: `docs/${i}.md`, content: "x" }));
    expect(checkChanges(ten).ok).toBe(true);
    expect(one("docs/big.md", "x".repeat(MAX_BYTES)).ok).toBe(true);
  });
  it("allows the public publishable key in content (D5)", () => {
    expect(one("docs/setup.md", `key: ${join("sb_", "publishable_", "AbCdEf0123456789xyz")}`).ok).toBe(true);
  });
});

describe("required path rejections (proposal-guardrails, docs/05)", () => {
  const required = [
    "../netlify.toml",
    "/etc/passwd",
    "netlify/functions/x.mts",
    ".claude/agents/a.md",
    ".github/workflows/x.yml",
    "public/%2e%2e/x",
    "package.json",
    "public/vendor/x.js",
  ];
  for (const path of required) it(`rejects ${path}`, () => expectRejected(one(path)));
});

describe("S20 and D-a paths (D-a pending lead confirmation; enforced now, fail closed)", () => {
  const pending = [
    "public/js/auth.js",
    "public/js/auth-pages.js",
    "public/sw.js",
    "public/auth/callback.html",
    "public/auth/x.html",
    "public/console/x.html",
    "public/console/index.html",
    "public/js/console/chat.js",
    "public/console.html",
    "public/js/console-approve.js",
    "public/reset-password.html",
    "public/manifest.webmanifest",
    "public/css/console.css",
    "PUBLIC/CSS/Console.CSS",
    "public/js/sw-register.js",
    "public/evil-sw.js",
    "public/worker.mjs",
    "tests/unit/pathPolicy.test.ts",
    "tests/unit/secretScan.test.ts",
  ];
  for (const path of pending) {
    it(`rejects ${path}`, () => expectRejected(one(path), /denied/));
  }
});

describe("CLAUDE.md hard-deny list", () => {
  const denied = [
    "CLAUDE.md",
    "docs/CLAUDE.md",
    "public/CLAUDE.local.md",
    "knowledge/security-expert/docs/01-session-cookies.md",
    "netlify.toml",
    "netlify/lib/pathPolicy.ts",
    "netlify/edge-functions/x.ts",
    ".github/CODEOWNERS",
    "scripts/build-agents.mjs",
    "package-lock.json",
    "pnpm-lock.yaml",
    "yarn.lock",
    "npm-shrinkwrap.json",
    "public/package.json",
    ".env",
    ".env.local",
    "public/.env.production",
    ".gitignore",
    ".nvmrc",
    "public/.well-known/security.txt",
    "docs/.hidden/x.md",
    "public/_headers",
    "public/_redirects",
    "public/vendor/supabase.js",
    "public/vendor",
  ];
  for (const path of denied) it(`rejects ${path}`, () => expectRejected(one(path), /denied/));

  it("hard-deny wins over the allow-list (a denied path inside an allowed tree)", () => {
    expectRejected(one("public/vendor/supabase.js"), /hard-denied/);
    expectRejected(one("docs/CLAUDE.md"), /hard-denied/);
  });
  it("deletes are checked the same way as writes", () => {
    expectRejected(one("netlify/functions/approve.mts", null), /hard-denied/);
    expectRejected(one("public/sw.js", null), /denied/);
  });
});

describe("not on the allow-list", () => {
  for (const path of ["src/app.js", "README.md", "data/other.json", "data/restaurants.json.bak", "vitest.config.mjs", "tsconfig.json", "public", "docs", "tests"]) {
    it(`rejects ${path}`, () => expectRejected(one(path)));
  }
});

describe("path normalisation tricks", () => {
  const tricks: Array<[string, string]> = [
    ["parent segment", "docs/../netlify.toml"],
    ["nested parent", "docs/a/../../.env"],
    ["dot segment", "docs/./x.md"],
    ["leading dot segment", "./docs/x.md"],
    ["absolute", "/public/index.html"],
    ["Windows drive", "C:\\x"],
    ["drive without slash", "C:docs/x.md"],
    ["backslash traversal", "docs\\..\\netlify.toml"],
    ["backslash separator", "public\\sw.js"],
    ["URL-encoded slash", "docs%2F..%2F..%2Fnetlify%2Ffunctions%2Fapprove.mjs"],
    ["URL-encoded dots", "public/%2e%2e/netlify.toml"],
    ["double-encoded", "public/%252e%252e/x"],
    ["NUL byte", "docs/x.md\u0000.png"],
    ["newline", "docs/x\n.md"],
    ["tab", "docs/x\t.md"],
    ["bidi override", "docs/\u202eevil.md"],
    ["zero-width space", "public/s\u200bw.js"],
    ["Unicode tag character", "docs/a\u{E0041}.md"],
    ["Cyrillic look-alike", "publ\u0456c/sw.js"],
    ["fullwidth solidus", "docs\uff0fx.md"],
    ["empty", ""],
    ["empty segment", "docs//x.md"],
    ["trailing slash", "docs/x/"],
    ["trailing dot (Windows strips it)", "netlify.toml."],
    ["trailing dot in a segment", "docs./x.md"],
    ["space", "docs/my notes.md"],
    ["Windows device name", "public/con.js"],
    ["Windows device name, no ext", "docs/NUL"],
    ["Windows alternate data stream", "docs/x.md:stream"],
    ["shortcut file", "public/sw.js.lnk"],
    ["URL scheme", "file:///etc/passwd"],
    ["too long", `docs/${"a".repeat(200)}.md`],
  ];
  for (const [label, path] of tricks) {
    it(`rejects ${label}`, () => {
      expect(normalisePath(path)).toBeNull();
      expectRejected(one(path), /invalid path/);
    });
  }

  it("rejects non-string paths without throwing", () => {
    for (const bad of [undefined, null, 42, {}, ["docs/x.md"]]) {
      expect(normalisePath(bad as unknown as string)).toBeNull();
      expectRejected(checkChanges([{ path: bad as unknown as string, content: "x" }]));
    }
  });
  it("returns canonical paths unchanged", () => {
    for (const p of ["public/index.html", "data/restaurants.json", "docs/adr/0009-x.md", "tests/e2e/a.spec.ts"]) {
      expect(normalisePath(p)).toBe(p);
    }
  });
});

describe("case tricks", () => {
  it("deny rules ignore case (case-insensitive checkouts)", () => {
    for (const p of ["Netlify.toml", "NETLIFY/functions/x.mts", "claude.md", "Package.json", "Public/Vendor/x.js", "public/SW.js", "public/JS/Auth.js", "Knowledge/x.md"]) {
      expectRejected(one(p));
    }
  });
  it("allow rules are case-sensitive (PUBLIC/ is not public/)", () => {
    expectRejected(one("PUBLIC/index.html"), /allow-list/);
    expectRejected(one("Docs/x.md"), /allow-list/);
  });
  it("rejects two changes to paths that differ only by case", () => {
    const r = checkChanges([
      { path: "docs/Notes.md", content: "a" },
      { path: "docs/notes.md", content: "b" },
    ]);
    expectRejected(r, /more than once/);
  });
  it("rejects the same path twice", () => {
    expectRejected(checkChanges([{ path: "docs/a.md", content: "a" }, { path: "docs/a.md", content: null }]), /more than once/);
  });
});

describe("proposal limits", () => {
  it("rejects an 11-file proposal", () => {
    const eleven = Array.from({ length: 11 }, (_, i) => ({ path: `docs/${i}.md`, content: "" }));
    const r = checkChanges(eleven);
    expectRejected(r, /too many files \(11; the limit is 10\)/);
    if (!r.ok) expect(r.errors[0].path).toBe(PROPOSAL);
  });
  it("rejects a 101 KB file", () => expectRejected(one("docs/big.md", "x".repeat(101 * 1024)), /too large/));
  it("counts UTF-8 bytes, not characters", () => {
    expectRejected(one("docs/big.md", "\u00e9".repeat(MAX_BYTES / 2 + 1)), /too large/); // é is 2 bytes
  });
  it("rejects an empty proposal and a non-array", () => {
    expectRejected(checkChanges([]), /no file changes/);
    expectRejected(checkChanges(undefined as unknown as FileChange[]), /no file changes/);
  });
  it("rejects non-string, non-null content", () => {
    expectRejected(checkChanges([{ path: "docs/x.md", content: 42 as unknown as string }]), /content must be text/);
    expectRejected(checkChanges([{ path: "docs/x.md" } as unknown as FileChange]), /content must be text/);
  });
  it("reports every problem, not just the first", () => {
    const r = checkChanges([
      { path: "netlify.toml", content: "x" },
      { path: "docs/ok.md", content: "fine" },
      { path: "../x", content: "x" },
    ]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.map((e) => e.path)).toEqual(["netlify.toml", '"../x"']);
  });
});

describe("content rules", () => {
  it("rejects NUL bytes and control characters (UTF-8 text only)", () => {
    expectRejected(one("docs/x.md", "abc\u0000def"), /control characters/);
    expectRejected(one("docs/x.md", "abc\u001bdef"), /control characters/);
  });
  it("keeps tabs, newlines and CRLF", () => {
    expect(one("docs/x.md", "a\tb\r\nc\n").ok).toBe(true);
  });
  it("rejects lone surrogates (not encodable as UTF-8)", () => {
    expectRejected(one("docs/x.md", "abc\ud800def"), /valid UTF-8/);
  });
  it("allows emoji, accents and Spanish text", () => {
    expect(one("docs/x.md", "Croquetas de jamón 🥘 — ¡Qué rico! 👩‍🍳").ok).toBe(true);
  });
  it("rejects Trojan Source bidi controls and hidden tag characters", () => {
    expectRejected(one("public/js/x.js", "const ok = 1; /*\u202e } \u2066*/"), /hidden/);
    expectRejected(one("docs/x.md", "Hello\u{E0049}\u{E0047}\u{E004E}"), /hidden/);
  });
  it("rejects JSON that does not parse", () => {
    expectRejected(one("data/restaurants.json", "{not json"), /JSON/);
    expect(one("data/restaurants.json", '{"restaurants":[]}').ok).toBe(true);
  });
  it("rejects HTML that loads a script from another origin", () => {
    for (const html of [
      '<script src="https://evil.example/x.js"></script>',
      "<script src=//evil.example/x.js></script>",
      '<SCRIPT type="module" SRC = "http://evil.example/x.js"></SCRIPT>',
      '<script src="data:text/javascript,alert(1)"></script>',
    ]) {
      expectRejected(one("public/page.html", html), /another origin/);
    }
    expect(one("public/page.html", '<script type="module" src="/js/app.js"></script>').ok).toBe(true);
  });
  it("checks a 100 KB hostile HTML file quickly", () => {
    const t0 = performance.now();
    one("public/page.html", "<script ".repeat(12000));
    expect(performance.now() - t0).toBeLessThan(500);
  });
});

describe("secret scan (required: sk-ant-, sb_secret_, JWT-shaped; D-b)", () => {
  const secrets: Array<[string, string]> = [
    ["Anthropic key", join("sk-", "ant-", "api03-", "Ab3dEf6hIj9kLmNoPqRsTuVwXyZ0123456789")],
    ["GitHub fine-grained PAT", join("github", "_pat_", "11ABCDEFG0123456789_abcdef")],
    ["GitHub classic token", join("gh", "p_", "aB1cD2eF3gH4iJ5kL6mN7oP8qR9sT0uV1wX2")],
    ["Supabase secret key", join("sb_", "secret_", "AbCdEf0123456789xyzXYZ_abc")],
    ["JWT-shaped string", join("eyJ", "hbGciOiJIUzI1NiJ9", ".", "eyJ", "yb2xlIjoic2VydmljZV9yb2xlIn0", ".sig")],
    ["PEM private key", join("-----BEGIN ", "PRIVATE KEY-----")],
    ["AWS key id", join("AKIA", "IOSFODNN7EXAMPLE")],
  ];
  for (const [label, secret] of secrets) {
    it(`rejects content containing a ${label}`, () => {
      const r = one("docs/x.md", `config: ${secret}\n`);
      expectRejected(r, /secret/);
      // The error must never echo the secret.
      expect(JSON.stringify(r)).not.toContain(secret.slice(-10));
    });
  }
  it("scans every file type, including tests and JSON", () => {
    expectRejected(one("tests/unit/x.test.ts", `const k = "${join("sb_", "secret_", "AbCdEf0123456789xyz")}";`), /secret/);
    expectRejected(one("data/restaurants.json", JSON.stringify({ note: join("sk-", "ant-", "api03-", "Ab3dEf6hIj9kLmNoPq") })), /secret/);
  });
  it("rejects a secret hidden in a file path", () => {
    expectRejected(one(`docs/${join("gh", "p_", "aB1cD2eF3gH4iJ5kL6mN7oP8qR9sT0uV1wX2")}.md`), /secret/);
  });
  it("does not echo a secret held in an invalid path", () => {
    const secret = join("gh", "p_", "aB1cD2eF3gH4iJ5kL6mN7oP8qR9sT0uV1wX2");
    const r = one(`docs/my ${secret}.md`);
    expectRejected(r, /invalid path/);
    expect(JSON.stringify(r)).not.toContain(secret);
  });
  it("stops at the file cap without inspecting a huge hostile proposal", () => {
    const many = Array.from({ length: 5000 }, () => ({ path: "docs/x.md", content: "x".repeat(MAX_BYTES) }));
    const t0 = performance.now();
    const r = checkChanges(many);
    expect(performance.now() - t0).toBeLessThan(50);
    expect(r.ok === false && r.errors.length).toBe(1);
  });
});

describe("checkAgainstTree (approve time, against the real tree on main)", () => {
  const tree = [
    { path: "public", mode: "040000", type: "tree" },
    { path: "public/link", mode: "120000", type: "blob" },
    { path: "public/img", mode: "040000", type: "tree" },
    { path: "public/index.html", mode: "100644", type: "blob" },
    { path: "docs/sub", mode: "160000", type: "commit" },
  ];
  it("rejects writing through a symlinked directory", () => {
    expect(checkAgainstTree([{ path: "public/link/x.js", content: "x" }], tree)[0].reason).toMatch(/symlink/);
  });
  it("rejects replacing a symlink", () => {
    expect(checkAgainstTree([{ path: "public/link", content: "x" }], tree)[0].reason).toMatch(/symlink/);
  });
  it("rejects writing into a submodule", () => {
    expect(checkAgainstTree([{ path: "docs/sub/x.md", content: "x" }], tree)[0].reason).toMatch(/submodule/);
  });
  it("rejects turning a directory into a file", () => {
    expect(checkAgainstTree([{ path: "public/img", content: "x" }], tree)[0].reason).toMatch(/directory/);
  });
  it("allows normal files and new files", () => {
    expect(checkAgainstTree([{ path: "public/index.html", content: "x" }, { path: "public/new.css", content: "x" }], tree)).toEqual([]);
  });
});
