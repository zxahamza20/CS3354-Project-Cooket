import { test } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { createRecipeStore } from "../db/recipeStore.js";

const url = process.env.SUPABASE_URL;
const secretKey = process.env.SUPABASE_SECRET_KEY;
const configured = Boolean(url && secretKey);

async function supabaseReachable() {
  if (!configured) return false;
  try {
    const res = await fetch(`${url.replace(/\/$/, "")}/auth/v1/health`, {
      headers: { apikey: secretKey },
    });
    return res.ok || res.status === 401 || res.status === 404;
  } catch {
    return false;
  }
}

test("live: seeded pasta search reaches MIN_FULL_MATCHES", async (t) => {
  if (!(await supabaseReachable())) {
    t.skip("SUPABASE_URL unreachable or keys missing — unit tests still cover the store");
    return;
  }

  const db = createClient(url, secretKey, { auth: { persistSession: false } });
  const store = createRecipeStore(db);

  const fixtures = [
    {
      url: "https://example.com/cooket-live-test/1",
      title: "Live Test Pasta 1",
      ingredients: ["pasta", "tomatoes", "garlic"],
      steps: ["mix"],
      text: "live",
    },
    {
      url: "https://example.com/cooket-live-test/2",
      title: "Live Test Pasta 2",
      ingredients: ["pasta", "tomato", "garlic"],
      steps: ["mix"],
      text: "live",
    },
    {
      url: "https://example.com/cooket-live-test/3",
      title: "Live Test Pasta 3",
      ingredients: ["12 oz pasta", "4 ripe tomatoes", "garlic clove"],
      steps: ["mix"],
      text: "live",
    },
  ];

  const saved = await store.saveRecipes(fixtures);
  assert.equal(saved.saved, 3);

  const found = await store.findStoredRecipes(["pasta", "tomatoes", "garlic"]);
  assert.ok(found, "expected a cache hit from the three full matches");
  assert.ok(found.some((recipe) => recipe.url.includes("cooket-live-test")));
});
