export interface FavoriteRecipe {
  url: string;
  title: string;
  ingredients: string[];
  steps: string[];
}

export const maxBackupBytes = 10 * 1024 * 1024;
const maxRecipeBytes = 256 * 1024; // Matches the favorites API's JSON body limit.
const encoder = new TextEncoder();

function recipeSnapshot({ url, title, ingredients, steps }: FavoriteRecipe): FavoriteRecipe {
  return { url, title, ingredients, steps };
}

function isText(value: unknown): value is string {
  return typeof value === "string" && !/[\u0000\p{Surrogate}]/u.test(value);
}

function isTextList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isText);
}

function readRecipe(value: unknown, index: number): FavoriteRecipe {
  const invalid = new Error(`Recipe ${index + 1} has an invalid URL or recipe details.`);
  if (!value || typeof value !== "object") throw invalid;

  const { url, title, ingredients, steps } = value as Partial<FavoriteRecipe>;
  if (!isText(url) || !isText(title) || !isTextList(ingredients) || !isTextList(steps)) throw invalid;

  let source: URL;
  try {
    source = new URL(url);
  } catch {
    throw invalid;
  }
  if (!["http:", "https:"].includes(source.protocol) || source.username || source.password) throw invalid;
  source.hash = "";
  if (source.href.length > 2048) throw invalid;

  const recipe = { url: source.href, title, ingredients, steps };
  if (encoder.encode(JSON.stringify(recipe)).byteLength > maxRecipeBytes) {
    throw new Error(`Recipe ${index + 1} is too large to save.`);
  }
  return recipe;
}

export function encodeFavoritesBackup(recipes: FavoriteRecipe[]): string {
  const backup = JSON.stringify({ version: 1, recipes: recipes.map(recipeSnapshot) });
  if (encoder.encode(backup).byteLength > maxBackupBytes) {
    throw new Error("Your favorites exceed the 10 MiB backup limit.");
  }
  return backup;
}

export function decodeFavoritesBackup(contents: string): FavoriteRecipe[] {
  let data: { version?: unknown; recipes?: unknown } | null;
  try {
    data = JSON.parse(contents.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("Choose a valid Cooket favorites JSON backup.");
  }
  if (data?.version !== 1 || !Array.isArray(data.recipes)) {
    throw new Error("Choose a Cooket favorites backup with a supported version.");
  }
  // Validate the entire file before saving any recipes.
  return data.recipes.map(readRecipe);
}

export async function importFavorites(
  recipes: FavoriteRecipe[],
  save: (recipe: FavoriteRecipe) => Promise<boolean>,
  signal: AbortSignal,
) {
  let imported = 0;
  let existing = 0;
  for (const recipe of recipes) {
    signal.throwIfAborted();
    try {
      if (await save(recipe)) existing++;
      else imported++;
    } catch {
      signal.throwIfAborted();
      break;
    }
  }
  signal.throwIfAborted();
  return { imported, existing, remaining: recipes.length - imported - existing };
}
