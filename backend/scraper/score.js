import { canonicalName, lineCovered, lineUses, parseIngredientLine, simplify } from "./normalize.js";

// Parsed lines are cached on the recipe object so ranking the same recipe twice doesn't parse it twice.
export function parsedIngredients(recipe) {
  if (!recipe.parsedIngredients) {
    Object.defineProperty(recipe, "parsedIngredients", {
      value: (recipe.ingredients ?? []).map(parseIngredientLine),
      enumerable: false,
    });
  }
  return recipe.parsedIngredients;
}

// matchScore is the percentage of the user's ingredients the recipe uses (P1 Q3 assumption).
export function scoreRecipe(recipe, ingredients) {
  const lines = parsedIngredients(recipe);
  const matched = ingredients.filter((ingredient) => lines.some((line) => lineUses(line, ingredient)));
  const missing = ingredients.filter((ingredient) => !matched.includes(ingredient));
  return {
    matchScore: ingredients.length ? Math.round((matched.length / ingredients.length) * 100) : 0,
    matched,
    missing,
  };
}

// Strict mode: every line must be something the user has, a pantry staple, or marked optional.
export function isStrictMatch(recipe, ingredients) {
  return parsedIngredients(recipe).every((line) => lineCovered(line, ingredients));
}

// Lines the recipe needs that the user didn't list (staples, optional lines and headings excluded).
export function extraIngredients(recipe, ingredients) {
  return parsedIngredients(recipe)
    .filter((line) => !lineCovered(line, ingredients))
    .map((line) => line.name);
}

// How many preference words appear in the recipe text. Used to rank when the AI agent is not available.
export function countTerms(recipe, terms) {
  const text = ` ${[recipe.title, recipe.text, ...(recipe.ingredients ?? []), ...(recipe.steps ?? [])]
    .map(canonicalName)
    .join(" ")} `;
  return terms.filter((term) => {
    const wanted = canonicalName(term) || simplify(term);
    return wanted && text.includes(` ${wanted} `);
  }).length;
}

// The shape the API returns. Raw scraped fields stay as scraped; parsedIngredients adds the measurements.
export function toResult(recipe, ingredients) {
  const { text, ...rest } = recipe;
  return {
    ...rest,
    ingredients: recipe.ingredients ?? [],
    steps: recipe.steps ?? [],
    parsedIngredients: parsedIngredients(recipe),
    ...scoreRecipe(recipe, ingredients),
    extraIngredients: extraIngredients(recipe, ingredients),
  };
}

// FR-03 "popular": the source site's rating, weighted by how many people rated it (P2 Q7 assumption).
export function popularity(recipe) {
  const { value, count } = recipe.rating ?? {};
  return Number.isFinite(value) ? value * Math.log10(1 + (count ?? 1)) : 0;
}

// Orders by matchScore, then preference fit (AI judgement if there is one, else preference words found),
// then fewer extra ingredients needed. sort: "popular" puts site rating before preference fit (FR-03).
export function rankRecipes(recipes, { ingredients, flavor, foodtype, texture, mode, sort }) {
  const terms = [flavor, foodtype, texture].flat().filter(Boolean);
  const candidates =
    mode === "strict" ? recipes.filter((recipe) => isStrictMatch(recipe, ingredients)) : recipes;
  // If the AI judged some recipes but not others (a failed batch), the others count as neutral (5 of 10)
  // rather than being compared on a different scale.
  const anyJudged = candidates.some((recipe) => recipe.ai);

  return candidates
    .map((recipe) => ({
      result: toResult(recipe, ingredients),
      fit: recipe.ai?.fit ?? (anyJudged ? 5 : countTerms(recipe, terms)),
      popularity: popularity(recipe),
    }))
    .sort(
      (a, b) =>
        b.result.matchScore - a.result.matchScore ||
        (sort === "popular" ? b.popularity - a.popularity : 0) ||
        b.fit - a.fit ||
        a.result.extraIngredients.length - b.result.extraIngredients.length,
    )
    .map(({ result }) => result);
}
