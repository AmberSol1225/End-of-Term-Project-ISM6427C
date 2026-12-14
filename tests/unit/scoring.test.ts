import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { completeness, completenessLabel, foldText, jaccard, matchLabel, matchScore, nameSimilarity, pairIngredients, parseSteps, tokens } from "../../netlify/lib/scoring.ts";

const jerk = JSON.parse(readFileSync(new URL("../fixtures/mealdb/lookup-52937.json", import.meta.url), "utf8")).meals[0];

describe("text helpers", () => {
  it("folds accents and case, removes stop words", () => {
    expect(foldText("Café  CON Leche!")).toBe("cafe con leche");
    expect(tokens("The House Ropa de la Casa")).toEqual(["ropa", "casa"]);
  });
  it("jaccard handles empties and overlap", () => {
    expect(jaccard([], [])).toBe(0);
    expect(jaccard(["a", "b"], ["b", "c"])).toBeCloseTo(1 / 3);
    expect(jaccard(["a"], ["a"])).toBe(1);
  });
  it("nameSimilarity is Jaccard on tokens", () => {
    expect(nameSimilarity("Jerk Chicken", "Jerk chicken with rice & peas")).toBeCloseTo(2 / 4) // "with" is a stop word; "&" is dropped;
    expect(nameSimilarity("Ropa Vieja", "ropa vieja")).toBe(1);
    expect(nameSimilarity("Flan", "Beef Wellington")).toBe(0);
  });
});

describe("matchScore", () => {
  it("is exactly 1 for a perfect match", () => {
    expect(matchScore({ dishName: "Ropa Vieja", mealName: "Ropa Vieja", restaurantCuisine: "Cuban", mealArea: "Cuban", dishType: "Beef", mealCategory: "Beef", keyIngredients: ["beef", "peppers"], mealIngredients: ["Beef", "Pepper"] })).toBe(1);
  });
  it("applies the weights 0.5/0.2/0.15/0.15", () => {
    expect(matchScore({ dishName: "x", mealName: "x", restaurantCuisine: "A", mealArea: "B" })).toBe(0.5);
    expect(matchScore({ dishName: "x", mealName: "y", restaurantCuisine: "Cuban", mealArea: "cuban" })).toBe(0.2);
    expect(matchScore({ dishName: "x", mealName: "y", dishType: "Beef", mealCategory: "Beef" })).toBe(0.15);
    expect(matchScore({ dishName: "x", mealName: "y", keyIngredients: ["a"], mealIngredients: ["a"] })).toBe(0.15);
  });
  it("returns 0 with nothing in common and no ingredient data", () => {
    expect(matchScore({ dishName: "x", mealName: "y" })).toBe(0);
  });
});

describe("matchLabel thresholds", () => {
  it.each([
    [1, "Close match"], [0.75, "Close match"], [0.74, "Similar dish"], [0.5, "Similar dish"],
    [0.49, "No home recipe yet"], [0, "No home recipe yet"], [null, "No home recipe yet"], [undefined, "No home recipe yet"],
  ])("%s -> %s", (s, label) => expect(matchLabel(s as number | null)).toBe(label));
});

describe("parseSteps and pairIngredients", () => {
  it("splits on line breaks and STEP markers, drops empties", () => {
    expect(parseSteps("One\r\n\r\nTwo\n  \nThree")).toEqual(["One", "Two", "Three"]);
    expect(parseSteps("STEP 1\nMix\nSTEP 2\nBake")).toEqual(["Mix", "Bake"]);
    expect(parseSteps("STEP 1 Mix STEP 2 Bake")).toEqual(["Mix", "Bake"]);
    expect(parseSteps(null)).toEqual([]);
  });
  it("pairs 1..20, skips empty names, keeps blank measures", () => {
    const out = pairIngredients({ strIngredient1: " Salt ", strMeasure1: "", strIngredient2: null, strMeasure2: "1 cup", strIngredient3: "", strIngredient4: "Oil", strMeasure4: null, strIngredient20: "Lime", strMeasure20: "1" });
    expect(out).toEqual([{ name: "Salt", measure: "" }, { name: "Oil", measure: "" }, { name: "Lime", measure: "1" }]);
  });
  it("reads all 20 slots of a real recorded meal", () => {
    expect(pairIngredients(jerk)).toHaveLength(20);
  });
});

describe("completeness", () => {
  const base = { strMeal: "x" };
  const ing = (n: number, measure = "1") => {
    const o: Record<string, string> = {};
    for (let i = 1; i <= n; i++) {
      o[`strIngredient${i}`] = `i${i}`;
      o[`strMeasure${i}`] = measure;
    }
    return o;
  };
  it("empty meal scores 0", () => expect(completeness(base).score).toBe(0));
  it("ingredients: 5 each, capped at 25", () => {
    expect(completeness({ ...ing(3), strMeasure1: "" }).score).toBe(15);
    expect(completeness({ ...ing(5), strMeasure1: "" }).score).toBe(25);
    expect(completeness({ ...ing(9), strMeasure1: "" }).score).toBe(25);
  });
  it("measures: 15 only when every ingredient has one", () => {
    expect(completeness(ing(1)).score).toBe(5 + 15);
    expect(completeness({ ...ing(2), strMeasure2: " " }).score).toBe(10);
  });
  it("instruction length is linear to 400 chars", () => {
    expect(completeness({ strInstructions: "a".repeat(200) }).score).toBe(13); // round(12.5)
    expect(completeness({ strInstructions: "a".repeat(400) }).score).toBe(25);
    expect(completeness({ strInstructions: "a".repeat(900) }).score).toBe(25);
  });
  it("steps need at least two", () => {
    expect(completeness({ strInstructions: "a\nb" }).score).toBe(Math.round((25 * 3) / 400) + 10);
    expect(completeness({ strInstructions: "a" }).score).toBe(Math.round(25 / 400));
  });
  it("thumb 10, youtube 10, source 5", () => {
    expect(completeness({ strMealThumb: "u" }).score).toBe(10);
    expect(completeness({ strYoutube: "u" }).score).toBe(10);
    expect(completeness({ strSource: "u" }).score).toBe(5);
    expect(completeness({ strMealThumb: " ", strYoutube: null, strSource: "" }).score).toBe(0);
  });
  it("a maximal meal is exactly 100", () => {
    expect(completeness({ ...ing(5), strInstructions: "a".repeat(250) + "\n" + "b".repeat(250), strMealThumb: "u", strYoutube: "u", strSource: "u" }).score).toBe(100);
  });
  it("scores the recorded jerk chicken meal", () => {
    const c = completeness(jerk);
    expect(c.score).toBeGreaterThanOrEqual(0);
    expect(c.score).toBeLessThanOrEqual(100);
  });
  it.each([[100, "Very complete"], [80, "Very complete"], [79, "Fairly complete"], [50, "Fairly complete"], [49, "Basic"], [0, "Basic"]])("label at %s -> %s", (s, l) =>
    expect(completenessLabel(s)).toBe(l));
});
