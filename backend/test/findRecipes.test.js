// The whole search pipeline with fake web search, scraper and AI. Oracles: QR-01 (time limit), ADR-02 (answer
// from the catalog), FR-02, P1 1.3 (strict mode), UC-01 4a (no results is not an error) and SD-09 (pipeline design).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createCatalog } from "../catalog/catalog.js";
import { createRecipeFinder, SETTINGS } from "../search/findRecipes.js";
import { parseSearch } from "../routes/webscrape.js";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const recipe = (title, ingredients, text = "") => ({ title, url: `https://site.test/${encodeURIComponent(title)}`, ingredients, steps: ["Cook."], text });
const memoryStore = (initial = []) => ({ name: "memory", loadAll: async () => initial, save: async () => {} });

function setup({ stored = [], web = {}, delays = {}, ai = {}, settings = {} } = {}) {
  const catalog = createCatalog({ store: memoryStore(stored) });
  const calls = { search: [], scrape: [], judge: 0 };
  const finder = createRecipeFinder(
    {
      catalog,
      searchMany: async (queries) => {
        calls.search.push(...queries);
        return queries.flatMap((query) => (web[query] ?? []).map((r) => r.url));
      },
      scrapeRecipe: async (url) => {
        calls.scrape.push(url);
        await sleep(delays[url] ?? 10);
        const found = Object.values(web).flat().find((r) => r.url === url);
        return found ? { recipe: found } : { skipped: "status 403" };
      },
      ai: {
        enabled: () => ai.enabled ?? false,
        embedQuery: async () => null,
        plan: ai.plan ?? (async (params) => ({ queries: [`${params.ingredients.join(" ")} recipe`], dishes: [], source: "fallback" })),
        judge: async (...args) => {
          calls.judge++;
          return ai.judge ? ai.judge(...args) : null;
        },
      },
    },
    { ...SETTINGS, budgetMs: 600, judgeReserveMs: 200, minJudgeMs: 50, ...settings },
  );
  return { finder, catalog, calls };
}

const eggParams = { ingredients: ["egg"], mode: "flexible" };

test("T59 ADR-02: with 3 stored recipes using every ingredient, the search is answered from the catalog", async () => {
  const stored = [recipe("Omelette", ["3 eggs"]), recipe("Fried egg", ["1 egg"]), recipe("Egg salad", ["4 eggs", "mayo"])];
  const { finder, calls } = setup({ stored });
  const { recipes, meta } = await finder(eggParams);
  assert.equal(meta.source, "catalog");
  assert.equal(recipes.length, 3);
  assert.ok(recipes.every((r) => r.matchScore === 100));
  await finder.idle();
  assert.equal(calls.search.length, 1, "one background refresh to grow the catalog");
  await finder(eggParams);
  await finder.idle();
  assert.equal(calls.search.length, 1, "no second refresh inside the cooldown");
});

test("T60 too few stored matches: the web is searched live and the new recipes are returned and stored", async () => {
  const web = { "egg recipe": [recipe("Shakshuka", ["4 eggs", "1 can tomatoes"])] };
  const { finder, catalog } = setup({ web });
  const { recipes, meta } = await finder(eggParams);
  assert.equal(meta.source, "live");
  assert.deepEqual(recipes.map((r) => r.title), ["Shakshuka"]);
  assert.ok(catalog.get(web["egg recipe"][0].url), "saved to the catalog");
});

test("T61 QR-01: a slow page doesn't hold the search past the budget; it joins the catalog when it finishes", async () => {
  const fast = recipe("Fast eggs", ["2 eggs"]);
  const slow = recipe("Slow eggs", ["2 eggs"]);
  const { finder, catalog } = setup({ web: { "egg recipe": [fast, slow] }, delays: { [slow.url]: 1500 } });
  const started = performance.now();
  const { recipes } = await finder(eggParams);
  const elapsed = performance.now() - started;
  assert.ok(elapsed < 600 + 150, `took ${Math.round(elapsed)} ms, budget 600`);
  assert.deepEqual(recipes.map((r) => r.title), ["Fast eggs"]);
  await finder.idle();
  assert.ok(catalog.get(slow.url), "slow recipe stored for next time");
});

test("T62 the AI judge filters out recipes that contradict the preferences and reports why", async () => {
  const soup = recipe("Egg drop soup", ["2 eggs", "4 cups broth"]);
  const cake = recipe("Sponge cake", ["4 eggs", "1 cup sugar"]);
  const { finder } = setup({
    web: { "egg recipe": [soup, cake] },
    ai: {
      enabled: true,
      judge: async (_params, recipes) =>
        new Map(recipes.map((r) => [r.url, r === cake ? { fit: 0, keep: false, reason: "a cake, not a soup" } : { fit: 9, keep: true, reason: "a soup" }])),
    },
  });
  const { recipes, meta } = await finder({ ...eggParams, foodtype: "soup" });
  assert.deepEqual(recipes.map((r) => r.title), ["Egg drop soup"]);
  assert.deepEqual(recipes[0].ai, { fit: 9, keep: true, reason: "a soup" });
  assert.deepEqual(meta.ai.filteredOut, [{ title: "Sponge cake", reason: "a cake, not a soup" }]);
});

test("T63 the AI judge failing or the AI being off still returns ranked results", async () => {
  const found = [recipe("Egg drop soup", ["2 eggs"], "soup"), recipe("Sponge cake", ["4 eggs"], "cake")];
  // With the AI off the fallback query includes the food type.
  const web = { "egg recipe": found, "egg soup recipe": found };
  const failing = setup({ web, ai: { enabled: true, judge: async () => null } });
  const result = await failing.finder({ ...eggParams, foodtype: "soup" });
  assert.equal(result.recipes.length, 2);
  assert.equal(result.recipes[0].title, "Egg drop soup", "preference words still rank without AI");

  const off = setup({ web });
  const offResult = await off.finder({ ...eggParams, foodtype: "soup" });
  assert.equal(off.calls.judge, 0);
  assert.equal(offResult.meta.ai.enabled, false);
  assert.equal(offResult.recipes[0].title, "Egg drop soup");
});

test("T64 the AI planner's queries are searched alongside the plain query", async () => {
  const web = {
    "egg recipe": [recipe("Boiled egg", ["1 egg"])],
    "egg frittata recipe": [recipe("Frittata", ["6 eggs", "1 cup spinach"])],
  };
  const { finder, calls } = setup({
    web,
    ai: { enabled: true, plan: async () => ({ queries: ["egg recipe", "egg frittata recipe"], dishes: ["frittata"], source: "ai" }) },
  });
  const { recipes, meta } = await finder(eggParams);
  assert.deepEqual(calls.search.sort(), ["egg frittata recipe", "egg recipe"]);
  assert.equal(recipes.length, 2);
  assert.deepEqual(meta.ai.dishes, ["frittata"]);
});

test("T65 strict mode: recipes needing unlisted ingredients are not returned", async () => {
  const web = { "egg recipe": [recipe("Fried egg", ["2 eggs", "1 tbsp olive oil", "salt"]), recipe("Quiche", ["3 eggs", "1 pie crust"])] };
  const { finder } = setup({ web });
  const { recipes } = await finder({ ingredients: ["egg"], mode: "strict" });
  assert.deepEqual(recipes.map((r) => r.title), ["Fried egg"]);
});

test("T66 UC-01 4a: nothing found is an empty list, not an error; recipes using none of the ingredients are dropped", async () => {
  const { finder } = setup({ web: { "egg recipe": [recipe("Toast", ["1 slice bread"])] } });
  const { recipes } = await finder(eggParams);
  assert.deepEqual(recipes, []);
});

test("T67 a web search that throws doesn't fail the search", async () => {
  const catalog = createCatalog({ store: memoryStore([recipe("Omelette", ["3 eggs"])]) });
  const finder = createRecipeFinder(
    {
      catalog,
      searchMany: async () => { throw new Error("TAVILY_API_KEY is not set"); },
      scrapeRecipe: async () => ({ skipped: "x" }),
      ai: { enabled: () => false },
    },
    { ...SETTINGS, budgetMs: 300 },
  );
  const { recipes } = await finder(eggParams);
  assert.deepEqual(recipes.map((r) => r.title), ["Omelette"]);
});

test("T68 request checks: missing ingredients, bad mode or sort, too many ingredients are 400 errors", () => {
  assert.deepEqual(parseSearch({}), { error: "ingredients is required" });
  assert.deepEqual(parseSearch({ ingredients: " , ," }), { error: "ingredients is required" });
  assert.deepEqual(parseSearch({ ingredients: "egg", mode: "loose" }), { error: "mode must be strict or flexible" });
  assert.deepEqual(parseSearch({ ingredients: "egg", sort: "newest" }), { error: "sort must be best or popular" });
  assert.match(parseSearch({ ingredients: Array(21).fill("x").map((x, i) => x + i).join(",") }).error, /at most 20/);
});

test("T69 request parsing: brackets, duplicates and blank preferences", () => {
  const { params } = parseSearch({ ingredients: "[egg, bacon, egg]", flavor: "  ", texture: "crispy" });
  assert.deepEqual(params.ingredients, ["egg", "bacon"]);
  assert.equal(params.mode, "flexible");
  assert.equal(params.sort, "best");
  assert.equal(params.flavor, undefined);
  assert.equal(params.texture, "crispy");
});

test("T72 SD-09: with nothing usable stored, a live search waits past the budget for its first usable recipe, up to the hard limit", async () => {
  const slowFull = recipe("Slow omelette", ["3 eggs"]);
  const { finder } = setup({ web: { "egg recipe": [slowFull] }, delays: { [slowFull.url]: 900 }, settings: { hardLimitMs: 2000 } });
  const started = performance.now();
  const { recipes } = await finder(eggParams);
  const elapsed = performance.now() - started;
  assert.deepEqual(recipes.map((r) => r.title), ["Slow omelette"]);
  assert.ok(elapsed >= 850 && elapsed < 1300, `waited ${Math.round(elapsed)} ms for the first match`);

  const never = recipe("Never omelette", ["3 eggs"]);
  const capped = setup({ web: { "egg recipe": [never] }, delays: { [never.url]: 5000 }, settings: { hardLimitMs: 1000 } });
  const t = performance.now();
  await capped.finder(eggParams);
  assert.ok(performance.now() - t < 1300, "never waits past the hard limit");
});

test("T75 boundary: 2 stored full matches is not enough, the web is searched live", async () => {
  const stored = [recipe("Omelette", ["3 eggs"]), recipe("Fried egg", ["1 egg"])];
  const { finder, calls } = setup({ stored, web: { "egg recipe": [recipe("Egg salad", ["4 eggs"])] } });
  const { recipes, meta } = await finder(eggParams);
  assert.equal(meta.source, "catalog+live");
  assert.equal(recipes.length, 3);
  assert.deepEqual(calls.search, ["egg recipe"]);
});

test("T76 D13: with a usable partial match stored, a live search does not wait past the budget", async () => {
  const stored = [recipe("Egg fried rice", ["2 eggs", "1 cup rice"])];
  const slow = recipe("Slow egg bacon", ["2 eggs", "4 slices bacon"]);
  const { finder } = setup({ stored, web: { "egg bacon recipe": [slow] }, delays: { [slow.url]: 1500 }, settings: { hardLimitMs: 3000 } });
  const started = performance.now();
  const { recipes } = await finder({ ingredients: ["egg", "bacon"], mode: "flexible" });
  assert.ok(performance.now() - started < 600 + 150, "returned within the budget");
  assert.deepEqual(recipes.map((r) => r.title), ["Egg fried rice"]);
});

test("T77 background refresh skips when the catalog already has plenty of full matches", async () => {
  const stored = Array.from({ length: 10 }, (_, i) => recipe(`Eggs ${i}`, ["2 eggs"]));
  const { finder, calls } = setup({ stored });
  await finder(eggParams);
  await finder.idle();
  assert.equal(calls.search.length, 0);
});

test("T78 SD-09: strict mode never waits past the budget, even with nothing to show", async () => {
  const slow = recipe("Slow fried egg", ["2 eggs", "1 tbsp olive oil"]);
  const { finder } = setup({ web: { "egg recipe": [slow] }, delays: { [slow.url]: 1500 }, settings: { hardLimitMs: 3000 } });
  const started = performance.now();
  await finder({ ingredients: ["egg"], mode: "strict" });
  assert.ok(performance.now() - started < 600 + 150);
});
