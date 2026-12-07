// The Nemotron agent's two jobs: plan web searches, and judge retrieved recipes against the user's preferences.
// Every reply is validated; anything malformed falls back to the non-AI behaviour, so the AI can make results
// better but can never make a search fail.
import { chatJson } from "./nvidia.js";
import { JUDGE_SYSTEM, PLANNER_SYSTEM, judgeUser, plannerUser } from "./prompts.js";
import { buildQuery } from "../scraper/search.js";
import { parsedIngredients } from "../scraper/score.js";

const MAX_QUERIES = 3;
const MAX_QUERY_LENGTH = 100;

export function hasPreferences({ flavor, foodtype, texture }) {
  return Boolean(flavor || foodtype || texture);
}

// Cleans the planner's reply: strings only, short, ending in "recipe", no duplicates.
export function validateQueries(reply) {
  const queries = Array.isArray(reply?.queries) ? reply.queries : [];
  const cleaned = queries
    .filter((query) => typeof query === "string")
    .map((query) => query.replace(/["<>]/g, "").replace(/\s+/g, " ").trim().slice(0, MAX_QUERY_LENGTH))
    .filter((query) => query.split(" ").length >= 2)
    .map((query) => (/\brecipes?$/i.test(query) ? query : `${query} recipe`));
  return [...new Set(cleaned.map((query) => query.toLowerCase()))].slice(0, MAX_QUERIES);
}

/**
 * Returns { queries, dishes, source }. The plain ingredient query always comes first so a bad plan can't lose
 * the obvious search; the AI's queries add dish ideas and preferences on top.
 */
export async function planQueries(params, { chat = chatJson, timeoutMs = 1500 } = {}) {
  const fallback = buildQuery(params.ingredients, params);
  try {
    const reply = await chat({ system: PLANNER_SYSTEM, user: plannerUser(params), maxTokens: 250, timeoutMs });
    const queries = validateQueries(reply);
    if (queries.length === 0) throw new Error("planner returned no usable queries");
    const dishes = (Array.isArray(reply.dishes) ? reply.dishes : []).filter((d) => typeof d === "string").slice(0, 3);
    return { queries: [fallback, ...queries.filter((query) => query !== fallback.toLowerCase())].slice(0, MAX_QUERIES + 1), dishes, source: "ai" };
  } catch (error) {
    console.log(`Query planning fell back to the plain query: ${error.message}`);
    return { queries: [fallback], dishes: [], source: "fallback" };
  }
}

/**
 * Checks the judge's reply against the recipes it was shown. Ids that weren't in the prompt are dropped
 * (the model can't add recipes), fit is clamped to 0..10, and reasons are cut short.
 * Returns Map(url -> { fit, keep, reason }).
 */
export function validateJudgements(reply, recipes) {
  const judgements = new Map();
  const results = Array.isArray(reply?.results) ? reply.results : Array.isArray(reply) ? reply : [];
  for (const item of results) {
    const id = Number(item?.id);
    if (!Number.isInteger(id) || id < 1 || id > recipes.length) continue;
    const url = recipes[id - 1].url;
    if (judgements.has(url)) continue;
    const fit = Number(item.fit);
    judgements.set(url, {
      fit: Number.isFinite(fit) ? Math.min(10, Math.max(0, Math.round(fit))) : 5,
      keep: item.keep !== false,
      reason: typeof item.reason === "string" ? item.reason.replace(/\s+/g, " ").trim().slice(0, 120) : "",
    });
  }
  return judgements;
}

const ingredientNames = (recipe) => parsedIngredients(recipe).map((line) => line.name).filter(Boolean);

// Reply time grows with the number of recipes judged (each needs its own reasoned answer), so recipes are
// judged in small batches sent in parallel. Measured with 12 recipes: one call 4.2 s, batches of 3 about 1.2 s,
// of 2 about 1 s, of 1 about 0.7 s. Batches of 2 keep requests per search low for the API's rate limit.
const JUDGE_BATCH = 2;

async function judgeBatch(params, recipes, { chat, timeoutMs }) {
  const reply = await chat({
    system: JUDGE_SYSTEM,
    user: judgeUser(params, recipes, ingredientNames),
    maxTokens: 60 + recipes.length * 45,
    timeoutMs,
  });
  return validateJudgements(reply, recipes);
}

/**
 * RAG step: the retrieved recipes are put into the prompt as context and Nemotron judges each one.
 * Returns the validated Map (batches that failed are just missing from it), or null when every batch failed
 * (the caller then ranks without it).
 */
export async function judgeRecipes(params, recipes, { chat = chatJson, timeoutMs = 2000, batchSize = JUDGE_BATCH } = {}) {
  if (recipes.length === 0) return new Map();
  const batches = [];
  for (let i = 0; i < recipes.length; i += batchSize) batches.push(recipes.slice(i, i + batchSize));

  const settled = await Promise.allSettled(batches.map((batch) => judgeBatch(params, batch, { chat, timeoutMs })));
  const judgements = new Map(settled.flatMap((result) => (result.status === "fulfilled" ? [...result.value] : [])));
  const failed = settled.filter((result) => result.status === "rejected");
  if (failed.length) console.log(`Recipe judging: ${failed.length} of ${batches.length} batches failed (${failed[0].reason.message})`);
  return judgements.size > 0 ? judgements : null;
}

// With preferences given, a fit at or below this (below the neutral 5) counts as not matching them, even if the
// model said keep. Chosen after real runs where fit-4 recipes were ones the judge described as "not salmon".
const MIN_FIT_WITH_PREFERENCES = 4;

/**
 * Preference filtering. Removes recipes the judge marked keep:false (not a single recipe, or contradicts a stated
 * preference), and with preferences given also those with fit <= 4 (below neutral). If that would remove everything, nothing is
 * removed, so the user still sees the closest recipes. Recipes the judge didn't rate are kept.
 * Returns { kept, removed }, with each judged recipe carrying ai: { fit, keep, reason }.
 */
export function applyJudgements(recipes, judgements, { preferences = false } = {}) {
  if (!judgements) return { kept: recipes, removed: [] };
  const withAi = recipes.map((recipe) => (judgements.has(recipe.url) ? { ...recipe, ai: judgements.get(recipe.url) } : recipe));
  const rejected = (recipe) =>
    recipe.ai && (recipe.ai.keep === false || (preferences && recipe.ai.fit <= MIN_FIT_WITH_PREFERENCES));
  const kept = withAi.filter((recipe) => !rejected(recipe));
  const removed = withAi.filter(rejected);
  return kept.length > 0 ? { kept, removed } : { kept: withAi, removed: [] };
}
