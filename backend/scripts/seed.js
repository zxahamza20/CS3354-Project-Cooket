// Fills the recipe catalog with common ingredient combinations, so demo searches are answered from the catalog
// (fast, QR-01) instead of scraping live. Uses the same planner, search and scraper as a real search, without the
// time budget. Run with: npm run seed            (all combinations)
//                       npm run seed -- 5         (only the first 5)
// Each combination uses up to 4 Tavily searches. Recipes already in the catalog are not scraped again.
import { getCatalog } from "../catalog/index.js";
import { planQueries } from "../ai/agent.js";
import { aiEnabled } from "../ai/nvidia.js";
import { buildQuery, searchMany } from "../scraper/search.js";
import { closeBrowser, scrapeRecipe } from "../scraper/extract.js";

export const SEED_SEARCHES = [
  ["chicken", "rice"], ["egg", "spinach", "cheese"], ["pasta", "tomatoes", "garlic"], ["beef", "potatoes"],
  ["salmon", "lemon"], ["banana", "flour", "egg"], ["tofu", "broccoli", "soy sauce"], ["oats", "peanut butter"],
  ["ground beef", "tortillas", "cheese"], ["shrimp", "garlic", "butter"], ["chickpeas", "tomatoes", "onion"],
  ["potatoes", "eggs", "onion"], ["bread", "peanut butter", "jelly"], ["chicken", "broccoli", "pasta"],
  ["flour", "sugar", "butter"], ["apples", "cinnamon"], ["black beans", "rice", "corn"], ["pork", "apples"],
  ["mushrooms", "rice", "parmesan"], ["sweet potato", "black beans"], ["eggs", "bacon"], ["lentils", "carrots"],
  ["zucchini", "tomatoes", "cheese"], ["chicken", "potatoes", "carrots"],
];

const CONCURRENCY = 6;

async function inBatches(items, size, work) {
  const results = [];
  for (let i = 0; i < items.length; i += size) results.push(...(await Promise.all(items.slice(i, i + size).map(work))));
  return results;
}

async function seed(limit) {
  const catalog = getCatalog();
  await catalog.init();
  const before = catalog.size;
  console.log(`Catalog has ${before} recipes (${catalog.storeName}). AI planner ${aiEnabled() ? "on" : "off"}.`);

  for (const ingredients of SEED_SEARCHES.slice(0, limit)) {
    const params = { ingredients, mode: "flexible" };
    const { queries } = aiEnabled() ? await planQueries(params, { timeoutMs: 5000 }) : { queries: [buildQuery(ingredients)] };
    let urls = [];
    try {
      urls = (await searchMany(queries)).filter((url) => !catalog.get(url));
    } catch (error) {
      console.log(`  ${ingredients.join(", ")}: search failed (${error.message})`);
      continue;
    }
    const results = await inBatches(urls, CONCURRENCY, (url) => scrapeRecipe(url));
    const recipes = results.map((result) => result.recipe).filter(Boolean);
    await catalog.add(recipes);
    console.log(`  ${ingredients.join(", ")}: ${recipes.length} new recipes from ${urls.length} pages`);
  }

  console.log("Embedding new recipes...");
  await catalog.embedMissing();
  console.log(`Done: ${catalog.size} recipes (${catalog.size - before} new), ${catalog.vectorCount()} embedded.`);
}

const limit = Number(process.argv[2]) || SEED_SEARCHES.length;
try {
  await seed(limit);
} finally {
  await closeBrowser();
}
