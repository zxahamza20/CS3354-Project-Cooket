import { test } from "node:test";
import assert from "node:assert/strict";
import {
  containsFilter,
  createRecipeStore,
  MIN_FULL_MATCHES,
  stem,
  toRow,
} from "../db/recipeStore.js";

function mockSupabase({ selectResult, upsertError = null } = {}) {
  const state = { upserts: [], filters: null, limit: null };

  return {
    state,
    from(table) {
      assert.equal(table, "recipes");
      return {
        upsert: async (rows, options) => {
          state.upserts.push({ rows, options });
          return { error: upsertError };
        },
        select() {
          return {
            or(filters) {
              state.filters = filters;
              return {
                limit: async (count) => {
                  state.limit = count;
                  return selectResult ?? { data: [], error: null };
                },
              };
            },
          };
        },
      };
    },
  };
}

function recipe(url, title, ingredients) {
  return {
    url,
    title,
    ingredients,
    steps: ["step"],
    text: "fixture",
  };
}

test("stem drops plural endings used by the contains filter", () => {
  assert.equal(stem("tomatoes"), "tomato");
  assert.equal(stem("eggs"), "egg");
  assert.equal(stem("berries"), "berr");
  assert.equal(stem("moss"), "moss");
  assert.equal(stem("garlic"), "garlic");
});

test("containsFilter builds a quoted ilike clause and escapes quotes", () => {
  assert.equal(containsFilter("tomatoes"), 'ingredients_search.ilike."%tomato%"');
  assert.equal(containsFilter('oil "extra"'), 'ingredients_search.ilike."%oil \\"extra\\"%"');
});

test("toRow builds ingredients_search from the ingredient lines", () => {
  const row = toRow({
    url: "https://example.com/a",
    ingredients: ["2 Eggs", "Milk"],
    steps: [],
  });
  assert.equal(row.title, "Untitled recipe");
  assert.equal(row.ingredients_search, "2 eggs milk");
  assert.equal(row.text, "");
});

test("saveRecipes is a no-op when the database client is missing", async () => {
  const store = createRecipeStore(null);
  const result = await store.saveRecipes([recipe("https://example.com/a", "A", ["egg"])]);
  assert.deepEqual(result, { saved: 0 });
});

test("saveRecipes dedupes the same url in one batch before upsert", async () => {
  const db = mockSupabase();
  const store = createRecipeStore(db);
  const result = await store.saveRecipes([
    recipe("https://example.com/a", "Old title", ["egg"]),
    recipe("https://example.com/a", "New title", ["egg", "milk"]),
  ]);

  assert.equal(result.saved, 1);
  assert.equal(db.state.upserts.length, 1);
  assert.deepEqual(db.state.upserts[0].options, { onConflict: "url" });
  assert.equal(db.state.upserts[0].rows[0].title, "New title");
  assert.equal(db.state.upserts[0].rows[0].ingredients_search, "egg milk");
});

test("saveRecipes logs and returns saved 0 when upsert fails", async () => {
  const db = mockSupabase({ upsertError: { message: "permission denied" } });
  const store = createRecipeStore(db);
  const result = await store.saveRecipes([recipe("https://example.com/a", "A", ["egg"])]);
  assert.deepEqual(result, { saved: 0, error: { message: "permission denied" } });
});

test("loadAllRecipes orders and reads each catalog page until the last page", async () => {
  const rows = Array.from({ length: 1001 }, (_, index) =>
    recipe(`https://example.com/${index}`, `Recipe ${index}`, ["egg"]),
  );
  const ranges = [];
  const order = [];
  const query = {
    select() {
      return this;
    },
    order(column, options) {
      order.push([column, options.ascending]);
      return this;
    },
    async range(from, to) {
      ranges.push([from, to]);
      return { data: rows.slice(from, to + 1), error: null };
    },
  };
  const store = createRecipeStore({ from: () => query });

  assert.deepEqual(await store.loadAllRecipes(), rows);
  assert.deepEqual(ranges, [[0, 999], [1000, 1999]]);
  assert.deepEqual(order, [["created_at", true], ["id", true], ["created_at", true], ["id", true]]);
});

test("loadAllRecipes rejects on storage failure so the catalog can fall back", async () => {
  const query = {
    select() { return this; },
    order() { return this; },
    async range() { return { error: { message: "unavailable" } }; },
  };
  const store = createRecipeStore({ from: () => query });

  await assert.rejects(store.loadAllRecipes(), /Loading stored recipes failed: unavailable/);
});

test("findStoredRecipes returns null when the database client is missing", async () => {
  const store = createRecipeStore(null);
  assert.equal(await store.findStoredRecipes(["pasta", "tomatoes", "garlic"]), null);
});

test("findStoredRecipes returns null when Supabase reports an error", async () => {
  const db = mockSupabase({ selectResult: { data: null, error: { message: "timeout" } } });
  const store = createRecipeStore(db);
  assert.equal(await store.findStoredRecipes(["pasta"]), null);
});

test("findStoredRecipes returns null below the MIN_FULL_MATCHES boundary", async () => {
  assert.equal(MIN_FULL_MATCHES, 3);

  const candidates = [
    recipe("https://example.com/1", "One", ["pasta", "tomatoes", "garlic"]),
    recipe("https://example.com/2", "Two", ["pasta", "tomatoes", "garlic"]),
    recipe("https://example.com/3", "Eggplant only", ["1 eggplant", "oil"]),
  ];
  const db = mockSupabase({ selectResult: { data: candidates, error: null } });
  const store = createRecipeStore(db);

  // Only 2 recipes use every searched ingredient, so the cache must miss.
  assert.equal(await store.findStoredRecipes(["pasta", "tomatoes", "garlic"]), null);
});

test("findStoredRecipes returns stored rows at the MIN_FULL_MATCHES boundary", async () => {
  const candidates = [
    recipe("https://example.com/1", "One", ["pasta", "tomatoes", "garlic"]),
    recipe("https://example.com/2", "Two", ["pasta", "tomato", "garlic clove"]),
    recipe("https://example.com/3", "Three", ["12 oz pasta", "4 ripe tomatoes", "3 cloves garlic"]),
  ];
  const db = mockSupabase({ selectResult: { data: candidates, error: null } });
  const store = createRecipeStore(db);

  const found = await store.findStoredRecipes(["pasta", "tomatoes", "garlic"]);
  assert.ok(found);
  assert.equal(found.length, 3);
  assert.match(db.state.filters, /ingredients_search\.ilike\."%pasta%"/);
  assert.match(db.state.filters, /ingredients_search\.ilike\."%tomato%"/);
  assert.match(db.state.filters, /ingredients_search\.ilike\."%garlic%"/);
  assert.equal(db.state.limit, 50);
});

test("findStoredRecipes does not count eggplant as a full match for egg", async () => {
  const candidates = [
    recipe("https://example.com/1", "Egg dish", ["2 eggs", "butter"]),
    recipe("https://example.com/2", "Eggplant stew", ["1 eggplant", "oil"]),
    recipe("https://example.com/3", "More eggplant", ["roasted eggplant"]),
  ];
  const db = mockSupabase({ selectResult: { data: candidates, error: null } });
  const store = createRecipeStore(db);

  // Only one full egg match, so cache misses even though eggplant matched the loose contains filter.
  assert.equal(await store.findStoredRecipes(["egg"]), null);
});
