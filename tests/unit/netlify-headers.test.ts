// The security headers on /*, /auth/*, /console and /console/* must stay identical (security-expert, final gate).
// How Netlify combines overlapping [[headers]] rules is unverified, so each rule carries its own copy.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { parse } from "smol-toml";

const toml = parse(readFileSync(new URL("../../netlify.toml", import.meta.url), "utf8")) as {
  headers: { for: string; values: Record<string, string> }[];
};
const rule = (p: string) => toml.headers.find((h) => h.for === p)?.values;
const SECURITY = ["Content-Security-Policy", "Referrer-Policy", "X-Content-Type-Options", "Permissions-Policy"];

describe("netlify.toml security headers", () => {
  const base = rule("/*")!;
  it("the /* rule sets every security header", () => {
    for (const h of SECURITY) expect(base[h], h).toBeTruthy();
  });
  for (const p of ["/auth/*", "/console", "/console/*"]) {
    it(`${p} repeats the /* security headers exactly and is no-store`, () => {
      const v = rule(p)!;
      expect(v, p).toBeTruthy();
      for (const h of SECURITY) expect(v[h], `${p} ${h}`).toBe(base[h]);
      expect(v["Cache-Control"]).toBe("no-store");
    });
  }
});
