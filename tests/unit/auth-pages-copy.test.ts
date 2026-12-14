// Copy and announcement rules for the sign-in pages (public/js/auth-pages.js, public/auth/*.html),
// from Wren's review, docs/ux/flows-and-copy.md §14.1 g and §14.2 (Mira). The behaviour itself is
// exercised in a browser by the e2e specs; this guard keeps the agreed strings and the "terminal
// states move focus" rule from drifting back. It reads source text only: no DOM, no network.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "../..");
const js = readFileSync(join(root, "public/js/auth-pages.js"), "utf8");
const html = (name: string) => readFileSync(join(root, "public/auth", name), "utf8");

describe("auth pages copy (Wren §14.1 g)", () => {
  it("the email hint also fits a malformed address", () => {
    expect(js).toContain('email_missing: "Enter your email address, like name@example.com."');
    expect(js).not.toContain('"Enter your email address."');
  });

  it("the resend message stays neutral about whether the account exists", () => {
    expect(js).toContain('"If that address has an account, we sent another link."');
    expect(js).not.toContain('"We sent another link."');
  });
});

describe("auth pages announcements (Wren §14.2, §14.3)", () => {
  it("no view change skips moving focus, so every terminal state is read out", () => {
    expect(js).not.toMatch(/showView\([^)]*focus:\s*false/);
  });

  it("an unfocused summary is mirrored into the view's status region", () => {
    const body = /function showSummary[\s\S]*?\n}\n/.exec(js)?.[0] ?? "";
    expect(body).toMatch(/if \(focus\) box\.focus\(\);\s*else setStatus\(/);
  });

  it("every view that has an error summary also has a status region", () => {
    for (const page of ["login.html", "register.html", "forgot.html", "reset.html", "mfa.html", "callback.html"]) {
      const sections = html(page).split(/<section class="card" data-view=/).slice(1);
      for (const s of sections) {
        if (s.includes('data-role="error-summary"')) {
          expect(s, `${page} ${s.slice(0, 20)}`).toMatch(/role="status" data-role="status"/);
        }
      }
    }
  });

  it("the authenticator set-up view has a way out", () => {
    const enrol = html("mfa.html").split('data-view="enrol"')[1].split('data-view="challenge"')[0];
    expect(enrol).toContain('data-action="sign-out"');
  });
});
