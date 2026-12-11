// Scoring and ranking. Oracles: P1 Q3 (matchScore = share of the user's ingredients used),
// P1 1.3 (strict and flexible modes), FR-02 (multiple recipes returned, ranked).
import { test } from "node:test";
import assert from "node:assert/strict";
import { rankRecipes, scoreRecipe } from "../scraper/score.js";

const recipe = (title, ingredients, extra = {}) => ({ title, url: `https://example.com/${title}`, ingredients, steps: [], ...extra });

test("T16 Q3: matchScore is the rounded share of the user's ingredients the recipe uses", () => {
  const result = scoreRecipe(recipe("pbj", ["2 slices bread", "2 tbsp peanut butter"]), ["bread", "peanut butter", "jelly"]);
  assert.equal(result.matchScore, 67);
  assert.deepEqual(result.matched, ["bread", "peanut butter"]);
  assert.deepEqual(result.missing, ["jelly"]);
});

test("T17 Q3: a recipe using none of the ingredients scores 0, all of them 100", () => {
  assert.equal(scoreRecipe(recipe("x", ["1 cup flour"]), ["egg"]).matchScore, 0);
  assert.equal(scoreRecipe(recipe("y", ["2 eggs", "1 cup flour"]), ["egg", "flour"]).matchScore, 100);
});

test("T18 strict mode drops recipes that need an unlisted ingredient", () => {
  const recipes = [
    recipe("omelette", ["3 eggs", "1 tbsp butter", "salt"]),
    recipe("fried egg", ["2 eggs", "1 tbsp olive oil", "Salt and pepper to taste"]),
  ];
  const strict = rankRecipes(recipes, { ingredients: ["egg"], mode: "strict" });
  assert.deepEqual(strict.map((r) => r.title), ["fried egg"]);
  const flexible = rankRecipes(recipes, { ingredients: ["egg"], mode: "flexible" });
  assert.equal(flexible.length, 2);
});

test("T19 ranking: higher matchScore first, then preference fit", () => {
  const recipes = [
    recipe("plain rice", ["1 cup rice"]),
    recipe("spicy chicken rice", ["1 cup rice", "2 chicken thighs"], { text: "spicy" }),
    recipe("mild chicken rice", ["1 cup rice", "2 chicken thighs"], { text: "mild" }),
  ];
  const ranked = rankRecipes(recipes, { ingredients: ["chicken", "rice"], flavor: "spicy", mode: "flexible" });
  assert.deepEqual(ranked.map((r) => r.title), ["spicy chicken rice", "mild chicken rice", "plain rice"]);
});

test("T20 results keep the raw scraped lines and add parsed measurements", () => {
  const [result] = rankRecipes([recipe("r", ["1 ½ cups rice"], { text: "internal" })], {
    ingredients: ["rice"], mode: "flexible",
  });
  assert.deepEqual(result.ingredients, ["1 ½ cups rice"]);
  assert.equal(result.parsedIngredients[0].quantity, 1.5);
  assert.equal(result.parsedIngredients[0].unit, "cup");
  assert.equal(result.text, undefined, "internal ranking text is not returned");
});

test("T73 FR-03: sort=popular orders equal matches by site rating weighted by rating count; unrated last", () => {
  const recipes = [
    recipe("unrated", ["2 eggs"]),
    recipe("few ratings", ["2 eggs"], { rating: { value: 5, count: 2 } }),
    recipe("many ratings", ["2 eggs"], { rating: { value: 4.6, count: 900 } }),
  ];
  const ranked = rankRecipes(recipes, { ingredients: ["egg"], mode: "flexible", sort: "popular" });
  assert.deepEqual(ranked.map((r) => r.title), ["many ratings", "few ratings", "unrated"]);
  const lowerMatch = rankRecipes([...recipes, recipe("top rated, no eggs", ["1 cup rice"], { rating: { value: 5, count: 9999 } })], {
    ingredients: ["egg"], mode: "flexible", sort: "popular",
  });
  assert.equal(lowerMatch.at(-1).title, "top rated, no eggs", "matchScore still comes first");
});
