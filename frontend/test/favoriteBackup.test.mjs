import assert from "node:assert/strict";
import { test } from "node:test";
import {
  decodeFavoritesBackup,
  encodeFavoritesBackup,
  importFavorites,
  maxBackupBytes,
} from "../src/favoriteBackup.ts";

const soup = {
  url: "https://recipes.example/soup",
  title: "Tôm soup 🍲",
  ingredients: ["½ cup broth", "100 g shrimp"],
  steps: ["Simmer until done."],
};
const salad = { ...soup, url: "https://recipes.example/salad", title: "Salad" };
const toast = { ...soup, url: "https://recipes.example/toast", title: "Toast" };

function backup(recipes) {
  return JSON.stringify({ version: 1, recipes });
}

test("exports a versioned backup and round-trips original text without account or search metadata", () => {
  const exported = encodeFavoritesBackup([{ ...soup, user_id: "test-account", matchScore: 100 }]);
  assert.deepEqual(JSON.parse(exported), { version: 1, recipes: [soup] });
  assert.deepEqual(decodeFavoritesBackup(exported), [soup]);
  assert.deepEqual(decodeFavoritesBackup(encodeFavoritesBackup([])), []);
});

test("accepts a BOM and canonicalizes URLs without changing recipe text", () => {
  const raw = { ...soup, url: "https://RECIPES.example/soup#steps", user_id: "ignored" };
  assert.deepEqual(decodeFavoritesBackup("\uFEFF" + backup([raw])), [soup]);
});

test("rejects malformed, unversioned, and unsupported backups", () => {
  assert.throws(() => decodeFavoritesBackup("{"), /valid Cooket favorites JSON/);
  for (const text of ["null", "[]", "{}", '{"version":2,"recipes":[]}', '{"version":1,"recipes":{}}']) {
    assert.throws(() => decodeFavoritesBackup(text), /supported version/);
  }
});

test("rejects unsafe links, wrong field types, and strings that PostgreSQL cannot store", () => {
  const invalid = [
    { ...soup, url: "javascript:alert(1)" },
    { ...soup, url: "https://user:secret@recipes.example/soup" },
    { ...soup, url: "/soup" },
    { ...soup, url: "https://recipes.example/" + "x".repeat(2048) },
    { ...soup, title: 42 },
    { ...soup, ingredients: ["½ cup broth", 42] },
    { ...soup, steps: "Simmer." },
    { ...soup, steps: ["bad\u0000text"] },
    { ...soup, title: "\uD800" },
    null,
  ];
  for (const recipe of invalid) {
    assert.throws(() => decodeFavoritesBackup(backup([soup, recipe])), /Recipe 2 has an invalid/);
  }
});

test("counts file and recipe limits in UTF-8 bytes", () => {
  const oversizedRecipe = { ...soup, ingredients: ["🥕".repeat(70_000)] };
  assert.throws(() => decodeFavoritesBackup(backup([oversizedRecipe])), /Recipe 1 is too large/);
  const oversizedBackup = { ...soup, steps: ["x".repeat(maxBackupBytes)] };
  assert.throws(() => encodeFavoritesBackup([oversizedBackup]), /10 MiB backup limit/);
});

test("imports new recipes and counts existing favorites without replacing them", async () => {
  const saved = new Map([[soup.url, soup]]);
  const incoming = [{ ...soup, title: "Different title" }, salad, { ...salad, title: "Duplicate" }];

  const result = await importFavorites(incoming, async (recipe) => {
    if (saved.has(recipe.url)) return true;
    saved.set(recipe.url, recipe);
    return false;
  }, new AbortController().signal);

  assert.deepEqual(result, { imported: 1, existing: 2, remaining: 0 });
  assert.deepEqual([...saved.values()], [soup, salad]);
});

test("reports a partial import and safely retries the same backup", async () => {
  const saved = new Set();
  const attempted = [];
  let fail = true;
  async function save(recipe) {
    attempted.push(recipe.url);
    if (fail && recipe.url === salad.url) throw new Error("Temporary failure");
    const existing = saved.has(recipe.url);
    saved.add(recipe.url);
    return existing;
  }
  const recipes = [soup, salad, toast];
  const { signal } = new AbortController();
  assert.deepEqual(await importFavorites(recipes, save, signal), { imported: 1, existing: 0, remaining: 2 });
  assert.deepEqual(attempted, [soup.url, salad.url]);

  fail = false;
  assert.deepEqual(await importFavorites(recipes, save, signal), { imported: 2, existing: 1, remaining: 0 });
  assert.equal(saved.size, 3);
});

test("stops before sending another save when the signed-in view is closed", async () => {
  const controller = new AbortController();
  const attempted = [];
  await assert.rejects(importFavorites([soup, salad], async (recipe) => {
    attempted.push(recipe.url);
    controller.abort();
    return false;
  }, controller.signal), { name: "AbortError" });
  assert.deepEqual(attempted, [soup.url]);
});
