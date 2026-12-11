// The search pipeline behind GET /api/webscrape. One search, start to finish:
//
//   1. Retrieve  - embed the search (Nemotron) and pull matching recipes from the in-memory catalog (RAG retrieval).
//   2. Search    - if the catalog has fewer than 3 good matches, search the web live: the plain ingredient query
//                  starts at once, and the AI planner's queries join as soon as they arrive. Pages still loading
//                  at the cut-off keep going in the background and are added to the catalog for next time.
//   3. Judge     - Nemotron reads the best candidates (RAG context) and rates how well each fits the preferences;
//                  recipes that contradict them are filtered out.
//   4. Rank      - matchScore first (deterministic, QR-03), then the AI's preference fit.
//
// Every step has a time limit so the whole search fits QR-01 (3 s), and every AI step has a non-AI fallback.
import { buildQuery } from "../scraper/search.js";
import { isStrictMatch, rankRecipes, scoreRecipe } from "../scraper/score.js";
import { applyJudgements, hasPreferences } from "../ai/agent.js";

const numberSetting = (name, fallback) => Number(process.env[name]) || fallback;

export const SETTINGS = {
  // Total time for a search. QR-01 asks for 3 s; this leaves room for the network to the browser.
  budgetMs: numberSetting("SEARCH_BUDGET_MS", 2800),
  // When there is nothing usable to show (no stored recipe uses any of the ingredients), a live search may wait
  // past the budget, up to this, for its first usable recipe. Nothing fast is worse than something a little late
  // (QR-01 trade-off, SD-09).
  hardLimitMs: numberSetting("SEARCH_HARD_LIMIT_MS", 5000),
  // Time kept free for the AI judge at the end of a live search.
  judgeReserveMs: numberSetting("JUDGE_RESERVE_MS", 1400),
  // The shortest judge call worth making; with less time left the AI judge is skipped.
  minJudgeMs: 500,
  // Stored recipes using every ingredient needed to skip live scraping (same rule as the old database code).
  minGoodStored: 3,
  judgeLimit: 10,
  resultLimit: 20,
  // How often the same search may trigger a background scrape to grow the catalog.
  refreshCooldownMs: 6 * 60 * 60 * 1000,
  // Only grow the catalog in the background when it has fewer full matches than this, to save search credits.
  refreshBelow: 10,
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));

function searchKey({ ingredients, mode, flavor, foodtype, texture }) {
  return JSON.stringify([[...ingredients].map((i) => i.toLowerCase()).sort(), mode, flavor, foodtype, texture]);
}

export function queryText({ ingredients, flavor, foodtype, texture }) {
  return [flavor, texture, foodtype, "recipe with", ingredients.join(", ")].filter(Boolean).join(" ");
}

/**
 * deps:
 *   catalog                      see catalog/catalog.js
 *   searchMany(queries)          -> urls
 *   scrapeRecipe(url)            -> { recipe } | { skipped }
 *   ai.enabled()                 -> boolean
 *   ai.embedQuery(text)          -> vector
 *   ai.plan(params)              -> { queries, dishes, source }
 *   ai.judge(params, recipes, { timeoutMs }) -> Map | null
 */
export function createRecipeFinder(deps, settings = SETTINGS) {
  const { catalog } = deps;
  const now = deps.now ?? (() => performance.now());
  const lastLiveScrape = new Map();
  const background = new Set();

  function track(promise) {
    background.add(promise);
    promise.finally(() => background.delete(promise));
    return promise;
  }

  /**
   * Searches the web and scrapes the results. Returns the recipes finished by cutoffAt; the rest keep going and
   * are added to the catalog when done. waves is a list of promises of query lists, started as each arrives.
   */
  async function liveSearch(waves, cutoffAt, { waitForUsable = null, hardLimitAt = cutoffAt } = {}) {
    const seen = new Set();
    const done = [];
    const scrapes = [];
    let foundFull;
    const firstFull = new Promise((resolve) => (foundFull = resolve));

    const startWave = async (queriesPromise) => {
      const queries = (await queriesPromise).filter(Boolean);
      if (queries.length === 0) return;
      const urls = await deps.searchMany(queries);
      for (const url of urls) {
        if (seen.has(url) || catalog.get(url)) continue; // Already stored recipes come from retrieval.
        seen.add(url);
        scrapes.push(
          deps.scrapeRecipe(url).then(({ recipe, skipped }) => {
            if (recipe) {
              done.push(recipe);
              if (waitForUsable && waitForUsable(recipe)) foundFull();
            } else console.log(`Skipped, ${skipped}: ${url}`);
          }),
        );
      }
    };

    const started = waves.map((wave) => startWave(wave).catch((error) => console.log(`Web search failed: ${error.message}`)));
    const everything = Promise.allSettled(started).then(() => Promise.allSettled(scrapes));
    // An infinite cut-off (background scrapes) waits for everything; setTimeout can't take Infinity (defect D14).
    await (Number.isFinite(cutoffAt) ? Promise.race([everything, sleep(cutoffAt - now())]) : everything);
    if (waitForUsable && !done.some(waitForUsable)) {
      await Promise.race([everything, firstFull, sleep(hardLimitAt - now())]);
    }

    const inTime = [...done];
    // add() puts them in memory at once; saving to the store finishes in the background.
    track(catalog.add(inTime));
    // Whatever finishes after the cut-off still goes into the catalog, so the next search is faster.
    track(everything.then(() => catalog.add(done.filter((recipe) => !inTime.includes(recipe)))));
    return { recipes: inTime, urls: seen.size };
  }

  // Grows the catalog after a search that was answered from it, at most once per cooldown per search.
  function refreshInBackground(params, planPromise) {
    const key = searchKey(params);
    const last = lastLiveScrape.get(key);
    if (last !== undefined && now() - last < settings.refreshCooldownMs) return;
    lastLiveScrape.set(key, now());
    track(liveSearch([planPromise.then((plan) => plan.queries)], Infinity).catch(() => {}));
  }

  async function findRecipes(params) {
    const startedAt = now();
    const deadline = startedAt + settings.budgetMs;
    const timings = {};
    const mark = (name) => (timings[name] = Math.round(now() - startedAt));
    const aiOn = deps.ai.enabled();
    const preferences = hasPreferences(params);
    const fallbackQuery = buildQuery(params.ingredients, params);

    await catalog.init();

    // Planning and query embedding both start at once; the plan is only waited for if we scrape live.
    const planPromise = aiOn
      ? deps.ai.plan(params)
      : Promise.resolve({ queries: [fallbackQuery], dishes: [], source: "fallback" });
    const queryVector = aiOn ? await deps.ai.embedQuery(queryText(params)).catch(() => null) : null;
    mark("embedded");

    // 1. Retrieve from the catalog.
    const retrieved = catalog
      .retrieve({ ingredients: params.ingredients, queryVector, limit: 60 })
      .filter((item) => item.matched > 0);
    const similarity = new Map(retrieved.map((item) => [item.recipe.url, item.similarity]));
    const goodStored = retrieved.filter(
      (item) =>
        item.matched === params.ingredients.length &&
        (params.mode !== "strict" || isStrictMatch(item.recipe, params.ingredients)),
    ).length;
    mark("retrieved");

    // 2. Live search when the catalog can't answer well enough.
    let source = "catalog";
    let live = { recipes: [], urls: 0 };
    if (goodStored < settings.minGoodStored) {
      source = retrieved.length ? "catalog+live" : "live";
      const cutoffAt = aiOn ? deadline - settings.judgeReserveMs : deadline - 100;
      const aiQueries = planPromise.then((plan) => plan.queries.filter((query) => query !== fallbackQuery));
      const usable = (recipe) =>
        scoreRecipe(recipe, params.ingredients).matchScore > 0 &&
        (params.mode !== "strict" || isStrictMatch(recipe, params.ingredients));
      const storedUsable = retrieved.some((item) => usable(item.recipe));
      live = await liveSearch([Promise.resolve([fallbackQuery]), aiQueries], cutoffAt, {
        // With nothing usable stored, wait for the first usable live recipe: in flexible mode past the budget up to
        // the hard limit, in strict mode only until the budget runs out. Measured over 200 searches, waiting past the
        // budget gave a strict search a late result 4 times and waited the full limit for nothing 12 times (SD-09).
        waitForUsable: storedUsable ? null : usable,
        hardLimitAt:
          params.mode === "strict"
            ? deadline - (aiOn ? settings.minJudgeMs : 100)
            : startedAt + settings.hardLimitMs - (aiOn ? settings.minJudgeMs * 2 : 0),
      });
      lastLiveScrape.set(searchKey(params), now());
      mark("scraped");
    } else if (goodStored < settings.refreshBelow) {
      refreshInBackground(params, planPromise);
    }

    // Candidates: stored and freshly scraped, strict mode applied, best deterministic matches first.
    const pool = new Map(retrieved.map((item) => [item.recipe.url, item.recipe]));
    for (const recipe of live.recipes) pool.set(recipe.url, recipe);
    const candidates = [...pool.values()]
      .filter((recipe) => params.mode !== "strict" || isStrictMatch(recipe, params.ingredients))
      .map((recipe) => ({ recipe, score: scoreRecipe(recipe, params.ingredients).matchScore }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || (similarity.get(b.recipe.url) ?? 0) - (similarity.get(a.recipe.url) ?? 0))
      .map((item) => item.recipe)
      .slice(0, settings.judgeLimit);

    // 3. Judge with Nemotron, if there is time left.
    let judgements = null;
    // Past the budget (a slow first search) the judge still gets a short slot, the search is already late.
    const timeLeft = Math.max(deadline - now(), now() > deadline ? settings.minJudgeMs * 2 : 0);
    if (aiOn && candidates.length > 0 && timeLeft >= settings.minJudgeMs) {
      judgements = await deps.ai.judge(params, candidates, { timeoutMs: timeLeft });
    }
    mark("judged");
    const { kept, removed } = applyJudgements(candidates, judgements, { preferences });

    // 4. Rank.
    const recipes = rankRecipes(kept, params).slice(0, settings.resultLimit);
    const plan = await Promise.race([planPromise, Promise.resolve(null)]);
    mark("total");

    return {
      recipes,
      meta: {
        source,
        ai: {
          enabled: aiOn,
          judged: judgements ? judgements.size : 0,
          filteredOut: removed.map((recipe) => ({ title: recipe.title, reason: recipe.ai.reason })),
          queries: source === "catalog" ? [] : plan?.queries ?? [fallbackQuery],
          dishes: plan?.dishes ?? [],
        },
        catalogSize: catalog.size,
        pagesScraped: live.urls,
        timings,
      },
    };
  }

  findRecipes.idle = () => Promise.allSettled([...background]);
  return findRecipes;
}
