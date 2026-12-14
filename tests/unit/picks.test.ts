import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { addDays, buildReasons, candidatesOf, orderForDate, rankedForDate, todayInNewYork, weightOf, PICK_METHOD } from "../../netlify/lib/picks.ts";
import { parseRestaurants } from "../../netlify/lib/restaurants-data.ts";
import { normaliseMeal } from "../../netlify/lib/mealdb.ts";

const data = parseRestaurants(JSON.parse(readFileSync(new URL("../fixtures/restaurants.test.json", import.meta.url), "utf8")));
const cands = candidatesOf(data);
const jerk = normaliseMeal(JSON.parse(readFileSync(new URL("../fixtures/mealdb/lookup-52937.json", import.meta.url), "utf8")).meals[0]);

describe("candidates and weights", () => {
  it("only dishes with an idMeal and match >= 0.5", () => {
    expect(cands.map((c) => `${c.restaurant.slug}:${c.dish.name}`).sort()).toEqual([
      "test-cafe-hialeah:Ropa Vieja", "test-grill-boca:Jerk Chicken Rice", "test-jerk-miami:Jerk Chicken",
    ]);
  });
  it("better rank and match weigh more", () => {
    const a = cands.find((c) => c.dish.name === "Jerk Chicken")!;
    const b = cands.find((c) => c.dish.name === "Ropa Vieja")!;
    expect(weightOf(a)).toBeGreaterThan(weightOf(b));
  });
});

describe("rotation", () => {
  it("is stable for a date and independent of input order", () => {
    const a = orderForDate(cands, "2026-12-14").map((c) => c.dish.name);
    expect(orderForDate([...cands].reverse(), "2026-12-14").map((c) => c.dish.name)).toEqual(a);
    expect(orderForDate(cands, "2026-12-14").map((c) => c.dish.name)).toEqual(a);
  });
  it("covers every candidate once", () => {
    expect(orderForDate(cands, "2026-12-14")).toHaveLength(cands.length);
  });
  it("never repeats yesterday's first choice in first place, and varies across days", () => {
    const firsts: string[] = [];
    for (let i = 0; i < 30; i++) {
      const d = addDays("2026-12-01", i);
      const first = rankedForDate(cands, d)[0].dish.name;
      firsts.push(first);
    }
    for (let i = 1; i < firsts.length; i++) {
      const prevPrimary = orderForDate(cands, addDays("2026-12-01", i - 1))[0].dish.name;
      expect(firsts[i]).not.toBe(prevPrimary);
    }
    expect(new Set(firsts).size).toBeGreaterThan(1);
  });
  it("favours rank-1 dishes over many days", () => {
    const wins: Record<string, number> = {};
    for (let i = 0; i < 300; i++) {
      const n = orderForDate(cands, addDays("2026-01-01", i))[0].dish.name;
      wins[n] = (wins[n] ?? 0) + 1;
    }
    expect(wins["Jerk Chicken"]).toBeGreaterThan(wins["Ropa Vieja"]);
  });
});

describe("dates", () => {
  it("addDays crosses month and year", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
  it("uses the America/New_York calendar day", () => {
    expect(todayInNewYork(new Date("2026-12-15T03:30:00Z"))).toBe("2026-12-14"); // 22:30 EST
    expect(todayInNewYork(new Date("2026-12-15T05:30:00Z"))).toBe("2026-12-15");
    expect(todayInNewYork(new Date("2026-07-01T03:30:00Z"))).toBe("2026-06-30"); // EDT
  });
});

describe("reasons and method", () => {
  it("builds honest reasons from real data", () => {
    const c = cands.find((x) => x.dish.name === "Jerk Chicken")!;
    const r = buildReasons(c, jerk);
    expect(r[0]).toBe("Signature dish #1 at Test Jerk House");
    expect(r).toContain("Close match to the restaurant's version");
    expect(r).toContain("Jamaican cuisine");
    expect(r.join(" ")).not.toMatch(/popular|trend|best|top[- ]rated|rating|stars/i);
  });
  it("says Similar for 0.5-0.74 and mentions video only when present", () => {
    const c = cands.find((x) => x.dish.name === "Ropa Vieja")!;
    const r = buildReasons(c, { ...jerk, youtube: null, completeness: { score: 90, label: "Very complete" } });
    expect(r).toContain("Similar to the restaurant's version");
    expect(r).toContain("Complete recipe");
    expect(r).not.toContain("Complete recipe with video");
  });
  it("method is explicit about no popularity data", () => {
    expect(PICK_METHOD).toMatch(/not a popularity or trend ranking/);
  });
});
