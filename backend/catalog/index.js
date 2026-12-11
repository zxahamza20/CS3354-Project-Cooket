// Builds the one catalog the server uses. Supabase is the main store when configured; a local file always
// mirrors it, so if Supabase is down at startup the catalog still loads (risk R1).
import { fileURLToPath } from "node:url";
import { supabase } from "../db/client.js";
import { loadAllRecipes, saveRecipes } from "../db/recipes.js";
import { aiEnabled, embed, EMBED_MODEL } from "../ai/nvidia.js";
import { createCatalog } from "./catalog.js";
import { createFileStore } from "./fileStore.js";

const DATA_DIR = process.env.CATALOG_DIR ?? fileURLToPath(new URL("../data/", import.meta.url));

export function createMirroredStore(primary, mirror) {
  return {
    name: `${primary.name} + ${mirror.name}`,
    async loadAll() {
      try {
        const recipes = await primary.loadAll();
        // Recipes only the mirror has (saved while the primary was down) are kept too.
        const urls = new Set(recipes.map((recipe) => recipe.url));
        const local = await mirror.loadAll();
        // The mirror keeps fields the primary's table has no column for (rating, time), so prefer it per URL.
        const localByUrl = new Map(local.map((recipe) => [recipe.url, recipe]));
        return [
          ...recipes.map((recipe) => localByUrl.get(recipe.url) ?? recipe),
          ...local.filter((recipe) => !urls.has(recipe.url)),
        ];
      } catch (error) {
        console.error(`${error.message}. Using the local catalog file instead.`);
        return mirror.loadAll();
      }
    },
    async save(fresh, all) {
      await Promise.all([primary.save(fresh, all), mirror.save(fresh, all)]);
    },
  };
}

const supabaseStore = {
  name: "supabase",
  loadAll: loadAllRecipes,
  save: (fresh) => saveRecipes(fresh),
};

let catalog;
export function getCatalog() {
  if (!catalog) {
    const file = createFileStore(`${DATA_DIR}/recipes.json`);
    catalog = createCatalog({
      store: supabase ? createMirroredStore(supabaseStore, file) : file,
      embedPassages: aiEnabled() ? (texts) => embed(texts, "passage", { timeoutMs: 30000 }) : undefined,
      embeddingsPath: `${DATA_DIR}/embeddings.json`,
      embedModel: EMBED_MODEL,
    });
  }
  return catalog;
}
