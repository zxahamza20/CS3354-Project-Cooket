// The recipe catalog (P2 ADR-02): every recipe the scraper has found, kept in memory for fast searches,
// saved to Supabase (or a local file when Supabase isn't available), with an embedding per recipe for retrieval.
// This is the retrieval half of the RAG pipeline: it finds the stored recipes the AI agent is shown.
import { readFile, writeFile, mkdir, rename } from "node:fs/promises";
import { dirname } from "node:path";
import { scoreRecipe, parsedIngredients } from "../scraper/score.js";
import { cosine, normalize, pack, topK, unpack } from "./vectors.js";

// Text that represents a recipe for embedding: what it is, how it is described, and what goes in it.
export function recipeDocument(recipe) {
  const names = parsedIngredients(recipe).map((line) => line.name).filter(Boolean);
  return [recipe.title, recipe.text, `Ingredients: ${names.join(", ")}`, (recipe.steps ?? []).slice(0, 2).join(" ")]
    .filter(Boolean)
    .join("\n");
}

// Recipes loaded from storage may predate missingFields; work it out again.
function withDefaults(recipe) {
  const steps = recipe.steps ?? [];
  return {
    ...recipe,
    steps,
    totalMinutes: recipe.totalMinutes ?? null,
    servings: recipe.servings ?? null,
    rating: recipe.rating ?? null,
    text: recipe.text ?? "",
    missingFields: recipe.missingFields ?? (steps.length ? [] : ["steps"]),
  };
}

/**
 * @param {object} options
 * @param {object} options.store         { name, loadAll(), save(recipes, all) }
 * @param {Function} [options.embedPassages]  texts -> vectors, or undefined when the AI is off
 * @param {string} [options.embeddingsPath]   where to cache embeddings
 * @param {string} [options.embedModel]       cached vectors from another model are thrown away
 */
export function createCatalog({ store, embedPassages, embeddingsPath, embedModel = "none" }) {
  const recipes = new Map(); // url -> recipe
  const vectors = new Map(); // url -> normalized Float32Array
  let embedding = null; // the running embed job, so two jobs never overlap
  let ready = null;

  async function loadVectors() {
    if (!embeddingsPath) return;
    try {
      const cache = JSON.parse(await readFile(embeddingsPath, "utf8"));
      if (cache.model !== embedModel) return;
      for (const [url, packed] of Object.entries(cache.vectors ?? {})) vectors.set(url, unpack(packed));
    } catch (error) {
      if (error.code !== "ENOENT") console.error(`Reading the embedding cache failed: ${error.message}`);
    }
  }

  async function saveVectors() {
    if (!embeddingsPath) return;
    const packed = Object.fromEntries([...vectors].filter(([url]) => recipes.has(url)).map(([url, v]) => [url, pack(v)]));
    await mkdir(dirname(embeddingsPath), { recursive: true });
    await writeFile(`${embeddingsPath}.tmp`, JSON.stringify({ model: embedModel, vectors: packed }));
    await rename(`${embeddingsPath}.tmp`, embeddingsPath);
  }

  // Embeds every recipe that has no vector yet. Runs in the background after recipes are added.
  async function embedMissing() {
    if (!embedPassages) return 0;
    if (embedding) return embedding;
    embedding = (async () => {
      const pending = [...recipes.values()].filter((recipe) => !vectors.has(recipe.url));
      if (pending.length === 0) return 0;
      try {
        const result = await embedPassages(pending.map(recipeDocument));
        pending.forEach((recipe, i) => result[i] && vectors.set(recipe.url, normalize(result[i])));
        await saveVectors();
        return pending.length;
      } catch (error) {
        console.error(`Embedding recipes failed, retrieval uses keywords only: ${error.message}`);
        return 0;
      }
    })().finally(() => {
      embedding = null;
    });
    return embedding;
  }

  const catalog = {
    get size() {
      return recipes.size;
    },
    get storeName() {
      return store.name;
    },
    vectorCount: () => vectors.size,

    init() {
      ready ??= (async () => {
        try {
          for (const recipe of await store.loadAll()) recipes.set(recipe.url, withDefaults(recipe));
        } catch (error) {
          console.error(`Loading the recipe catalog failed, starting empty: ${error.message}`);
        }
        await loadVectors();
        embedMissing(); // Not awaited, the server can answer searches while this runs.
      })();
      return ready;
    },

    get: (url) => recipes.get(url),
    all: () => [...recipes.values()],

    // Adds or replaces recipes (by URL) and saves them. Never throws: a failed save only means slower searches later.
    async add(newRecipes) {
      const fresh = newRecipes.filter(Boolean).map(withDefaults);
      if (fresh.length === 0) return;
      for (const recipe of fresh) {
        recipes.set(recipe.url, recipe);
        vectors.delete(recipe.url); // Re-embed, the page may have changed.
      }
      try {
        await store.save(fresh, catalog.all());
      } catch (error) {
        console.error(`Saving recipes failed: ${error.message}`);
      }
      embedMissing();
    },

    embedMissing,

    /**
     * Finds the stored recipes most worth showing the agent for this search.
     * Keyword half: recipes that use at least one of the user's ingredients (exact matcher from score.js).
     * Vector half: recipes whose embedding is closest to the search, which catches recipes that fit the
     * preferences ("spicy", "soup") even when their wording differs.
     * Returns [{ recipe, matched, similarity }], best first.
     */
    retrieve({ ingredients, queryVector, limit = 30, vectorK = 10 }) {
      const query = queryVector ? normalize(queryVector) : null;
      const similarity = (recipe) => (query && vectors.has(recipe.url) ? cosine(query, vectors.get(recipe.url)) : 0);

      const found = new Map();
      for (const recipe of recipes.values()) {
        const { matched } = scoreRecipe(recipe, ingredients);
        if (matched.length > 0) found.set(recipe.url, { recipe, matched: matched.length, similarity: similarity(recipe) });
      }
      if (query) {
        for (const { item, score } of topK([...recipes.values()], similarity, vectorK)) {
          if (!found.has(item.url) && score > 0) found.set(item.url, { recipe: item, matched: 0, similarity: score });
        }
      }
      return [...found.values()]
        .sort((a, b) => b.matched - a.matched || b.similarity - a.similarity)
        .slice(0, limit);
    },
  };
  return catalog;
}
