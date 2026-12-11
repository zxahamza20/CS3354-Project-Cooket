import { Router } from "express";
import { findRecipes } from "../search/index.js";
import { requireUser } from "../auth/requireUser.js";

const MODES = ["flexible", "strict"];
const SORTS = ["best", "popular"];
const MAX_INGREDIENTS = 20;
const MAX_LENGTH = 80;

const router = Router();

// Kept so spikes/S-01 and scripts can run a search without the HTTP layer. Returns the recipes only.
export async function scrapeRecipes(params) {
  return (await findRecipes({ mode: "flexible", ...params })).recipes;
}

function text(value) {
  const cleaned = String(value ?? "").trim().slice(0, MAX_LENGTH);
  return cleaned || undefined;
}

// Checks the query string. Returns { params } or { error } for a 400.
export function parseSearch(query) {
  const ingredients = String(query.ingredients ?? "")
    .replace(/^\s*\[|\]\s*$/g, "") // Allow ingredients=[egg, bacon]
    .split(",")
    .map((ingredient) => ingredient.trim().slice(0, MAX_LENGTH))
    .filter(Boolean);
  const mode = query.mode ?? "flexible";
  const sort = query.sort ?? "best";

  if (ingredients.length === 0) return { error: "ingredients is required" };
  if (ingredients.length > MAX_INGREDIENTS) return { error: `at most ${MAX_INGREDIENTS} ingredients` };
  if (!MODES.includes(mode)) return { error: "mode must be strict or flexible" };
  if (!SORTS.includes(sort)) return { error: "sort must be best or popular" };

  return {
    params: {
      ingredients: [...new Set(ingredients)],
      mode,
      sort,
      flavor: text(query.flavor),
      foodtype: text(query.foodtype),
      texture: text(query.texture),
    },
  };
}

router.get("/", requireUser, async (req, res) => {
  const { params, error } = parseSearch(req.query);
  if (error) return res.status(400).json({ error });

  try {
    const { recipes, meta } = await findRecipes(params);
    console.log(
      `Search [${params.ingredients.join(", ")}] ${meta.source}: ${recipes.length} recipes in ${meta.timings.total} ms` +
        (meta.ai.enabled ? `, AI judged ${meta.ai.judged}, filtered ${meta.ai.filteredOut.length}` : ", AI off"),
    );
    res.json({ count: recipes.length, recipes, meta });
  } catch (error) {
    console.error("Search failed:", error);
    res.status(502).json({ error: "Recipe search failed, please try again" });
  }
});

export default router;
