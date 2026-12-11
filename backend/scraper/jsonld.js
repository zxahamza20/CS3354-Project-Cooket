// Pulls a schema.org Recipe out of a page's JSON-LD. Pure functions with no browser, so they can be tested on fixture HTML.

function isRecipe(node) {
  return [node?.["@type"]].flat().some((type) => String(type).toLowerCase() === "recipe");
}

// JSON-LD can be a single object, an array, or nested under @graph.
export function findRecipe(data) {
  if (!data || typeof data !== "object") return null;
  if (Array.isArray(data)) {
    for (const item of data) {
      const recipe = findRecipe(item);
      if (recipe) return recipe;
    }
    return null;
  }
  if (isRecipe(data)) return data;
  return findRecipe(data["@graph"]) ?? findRecipe(data.mainEntity);
}

// Instructions can be a string, HowToStep objects, or HowToSections of steps.
export function toSteps(instructions) {
  if (!instructions) return [];
  if (typeof instructions === "string") {
    // Some sites put every step in one string separated by new lines.
    return instructions.split(/\n+/);
  }
  if (Array.isArray(instructions)) return instructions.flatMap(toSteps);
  if (instructions.itemListElement) return toSteps(instructions.itemListElement);
  return toSteps(instructions.text ?? instructions.name);
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", frac12: "½", frac14: "¼", frac34: "¾", deg: "°" };

// Sites often leave HTML tags and entities inside JSON-LD strings.
export function cleanText(value) {
  return String(value ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&([a-z0-9]+);/gi, (match, name) => ENTITIES[name.toLowerCase()] ?? match)
    .replace(/\s+/g, " ")
    .trim();
}

export function cleanList(items) {
  return [items ?? []].flat().map(cleanText).filter(Boolean);
}

// "PT1H30M" -> 90. Returns null when missing or unreadable.
export function durationMinutes(value) {
  const match = String(value ?? "").match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/i);
  if (!match || !match[0].slice(1).replace("T", "")) return null;
  const [, days = 0, hours = 0, minutes = 0] = match.map((part) => Number(part ?? 0));
  const total = days * 1440 + hours * 60 + minutes;
  return total > 0 ? total : null;
}

function rating(aggregate) {
  if (!aggregate || typeof aggregate !== "object") return null;
  const value = Number(aggregate.ratingValue);
  const count = Number(aggregate.ratingCount ?? aggregate.reviewCount);
  if (!Number.isFinite(value)) return null;
  return { value: Math.round(value * 10) / 10, count: Number.isFinite(count) ? count : null };
}

// The recipe fields we keep. Everything is as the site published it, apart from stripping HTML tags.
export function fromRecipeNode(recipe) {
  return {
    title: cleanText(recipe.name ?? recipe.headline),
    ingredients: cleanList(recipe.recipeIngredient ?? recipe.ingredients),
    steps: cleanList(toSteps(recipe.recipeInstructions)),
    totalMinutes: durationMinutes(recipe.totalTime) ?? durationMinutes(recipe.cookTime),
    servings: cleanText([recipe.recipeYield].flat()[0]) || null,
    rating: rating(recipe.aggregateRating),
    // Used for ranking and the AI agent only, not returned to the client.
    text: [recipe.description, recipe.keywords, recipe.recipeCategory, recipe.recipeCuisine]
      .flat()
      .filter(Boolean)
      .map(cleanText)
      .join(" "),
  };
}

const SCRIPT_PATTERN = /<script[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi;

export function recipeFromScripts(scripts) {
  for (const script of scripts) {
    let data;
    try {
      data = JSON.parse(script.trim());
    } catch {
      continue; // Sites sometimes publish invalid JSON-LD.
    }
    const recipe = findRecipe(data);
    if (recipe) return fromRecipeNode(recipe);
  }
  return null;
}

export function recipeFromHtml(html) {
  return recipeFromScripts([...String(html).matchAll(SCRIPT_PATTERN)].map((match) => match[1]));
}

// Page title for when the recipe has no name.
export function pageTitle(html) {
  const og = String(html).match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
  const title = String(html).match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return cleanText(og?.[1] ?? title?.[1] ?? "");
}
