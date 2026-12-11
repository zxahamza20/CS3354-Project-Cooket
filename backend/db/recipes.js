import { supabase } from "./client.js";
import { createRecipeStore } from "./recipeStore.js";

export {
  MAX_STORED_RESULTS,
  MIN_FULL_MATCHES,
  containsFilter,
  createRecipeStore,
  stem,
  toRow,
} from "./recipeStore.js";

const store = createRecipeStore(supabase);

export async function saveRecipes(recipes) {
  await store.saveRecipes(recipes);
}

export async function findStoredRecipes(ingredients) {
  return store.findStoredRecipes(ingredients);
}

export async function loadAllRecipes() {
  return store.loadAllRecipes();
}
