// netlify/lib/roles.ts is the one place role names live (supabase-rls-and-roles skill, R3).
// Lead decision 2026-12-14 (CLAUDE.md D5): only super_admin may use the console.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CONSOLE_ROLES, KNOWN_ROLES, isConsoleRole, isKnownRole } from "../../netlify/lib/roles";

const ROOT = resolve(__dirname, "../..");

describe("roles.ts", () => {
  it("KNOWN_ROLES is exactly user, admin, super_admin", () => {
    expect([...KNOWN_ROLES]).toEqual(["user", "admin", "super_admin"]);
  });

  it("CONSOLE_ROLES is exactly [super_admin] (project lead, 2026-12-14)", () => {
    expect([...CONSOLE_ROLES]).toEqual(["super_admin"]);
    expect(CONSOLE_ROLES).not.toContain("admin");
    expect(CONSOLE_ROLES).not.toContain("user");
  });

  it("CONSOLE_ROLES is a subset of KNOWN_ROLES", () => {
    for (const r of CONSOLE_ROLES) expect(KNOWN_ROLES).toContain(r);
  });

  it("both lists are frozen", () => {
    expect(Object.isFrozen(KNOWN_ROLES)).toBe(true);
    expect(Object.isFrozen(CONSOLE_ROLES)).toBe(true);
    expect(() => (CONSOLE_ROLES as string[]).push("admin")).toThrow();
  });

  it("matching is exact and case-sensitive", () => {
    for (const r of ["user", "admin", "super_admin"]) expect(isKnownRole(r)).toBe(true);
    for (const bad of ["Admin", " admin", "admin ", "", null, undefined, "owner", "SUPER_ADMIN", 1, ["admin"], {}]) {
      expect(isKnownRole(bad)).toBe(false);
      expect(isConsoleRole(bad)).toBe(false);
    }
    expect(isConsoleRole("super_admin")).toBe(true);
    expect(isConsoleRole("admin")).toBe(false);
    expect(isConsoleRole("user")).toBe(false);
  });

  it("KNOWN_ROLES mirrors the CHECK constraint in the profiles SQL", () => {
    const sql = readFileSync(join(ROOT, "knowledge/supabase-auth-engineer/examples/sql/01-profiles.sql"), "utf8");
    const m = /check\s*\(\s*role\s+in\s*\(([^)]*)\)\s*\)/i.exec(sql);
    expect(m, "CHECK (role in (...)) not found in 01-profiles.sql").not.toBeNull();
    const fromSql = [...m![1].matchAll(/'([^']+)'/g)].map((x) => x[1]).sort();
    expect(fromSql).toEqual([...KNOWN_ROLES].sort());
  });

  it("no other server file lists console role names (one place only)", () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(m?ts|m?js)$/.test(name) && !p.endsWith(join("netlify", "lib", "roles.ts"))) {
          if (/["'`]super_admin["'`]/.test(readFileSync(p, "utf8"))) offenders.push(relative(ROOT, p));
        }
      }
    };
    walk(join(ROOT, "netlify"));
    expect(offenders).toEqual([]);
  });
});
