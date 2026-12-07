// Wires the search pipeline to the real catalog, scraper and Nemotron agent.
import { getCatalog } from "../catalog/index.js";
import { searchMany } from "../scraper/search.js";
import { scrapeRecipe } from "../scraper/extract.js";
import { aiEnabled, embed } from "../ai/nvidia.js";
import { judgeRecipes, planQueries } from "../ai/agent.js";
import { createRecipeFinder } from "./findRecipes.js";

export const findRecipes = createRecipeFinder({
  catalog: getCatalog(),
  searchMany,
  scrapeRecipe,
  ai: {
    enabled: aiEnabled,
    embedQuery: async (text) => (await embed([text], "query", { timeoutMs: 800 }))[0],
    plan: (params) => planQueries(params),
    judge: (params, recipes, options) => judgeRecipes(params, recipes, options),
  },
});
