import { rankRecipes } from "../scraper/score.js";

export const MAX_STORED_RESULTS = 50;
// With fewer stored recipes than this using every searched ingredient, search live instead.
export const MIN_FULL_MATCHES = 3;
const PAGE_SIZE = 1000;
const MAX_LOADED = 20000;

export function toRow(recipe) {
  return {
    url: recipe.url,
    title: recipe.title || "Untitled recipe",
    ingredients: recipe.ingredients,
    ingredients_search: recipe.ingredients.join(" ").toLowerCase(),
    steps: recipe.steps ?? [],
    text: recipe.text ?? "",
  };
}

// Drops a plural ending so "tomatoes" also finds "tomato". This only narrows the candidates;
// rankRecipes() decides what actually matches.
export function stem(ingredient) {
  const word = ingredient.toLowerCase().trim();
  if (word.endsWith("ies")) return word.slice(0, -3);
  if (word.endsWith("es")) return word.slice(0, -2);
  if (word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

// Quoted so ingredients containing commas, dots or parentheses can't break the filter syntax.
export function containsFilter(ingredient) {
  const pattern = `%${stem(ingredient)}%`.replace(/["\\]/g, "\\$&");
  return `ingredients_search.ilike."${pattern}"`;
}

// Builds the store against a Supabase client (or null). Tests pass a fake client.
export function createRecipeStore(db) {
  return {
    // A failed catalog load lets the mirrored store reopen its local copy.
    async loadAllRecipes() {
      if (!db) return [];

      const recipes = [];
      for (let from = 0; from < MAX_LOADED; from += PAGE_SIZE) {
        const { data, error } = await db
          .from("recipes")
          .select("url, title, ingredients, steps, text")
          .order("created_at", { ascending: true })
          .order("id", { ascending: true })
          .range(from, from + PAGE_SIZE - 1);
        if (error) throw new Error(`Loading stored recipes failed: ${error.message}`);
        recipes.push(...data);
        if (data.length < PAGE_SIZE) break;
      }
      return recipes;
    },

    // Saves scraped recipes, replacing any stored recipe with the same url.
    // Never throws: a failed save shouldn't stop the user getting their scraped results.
    async saveRecipes(recipes) {
      // Postgres rejects an upsert that touches the same url twice in one batch.
      const rows = [...new Map(recipes.map((recipe) => [recipe.url, toRow(recipe)])).values()];
      if (!db || rows.length === 0) return { saved: 0 };

      const { error } = await db.from("recipes").upsert(rows, { onConflict: "url" });
      if (error) {
        console.error(`Saving recipes failed: ${error.message}`);
        return { saved: 0, error };
      }
      return { saved: rows.length };
    },

    // Returns stored recipes containing at least one ingredient, shaped like extractRecipe() output.
    // Returns null when there are too few good matches or the database isn't configured or
    // can't be reached, so the caller falls back to scraping.
    async findStoredRecipes(ingredients) {
      if (!db) return null;

      const { data, error } = await db
        .from("recipes")
        .select("url, title, ingredients, steps, text")
        .or(ingredients.map(containsFilter).join(","))
        .limit(MAX_STORED_RESULTS);

      if (error) {
        console.error(`Stored recipe lookup failed, scraping instead: ${error.message}`);
        return null;
      }

      // Same matching as the ranking, so a "full match" here is a 100% match score in the results.
      const ranked = rankRecipes(data, { ingredients, mode: "flexible" });
      const fullMatches = ranked.filter((recipe) => recipe.matchScore === 100).length;
      return fullMatches >= MIN_FULL_MATCHES ? data : null;
    },
  };
}
