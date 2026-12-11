// QR-01 check: "results within 3 seconds for at least 95% of searches with 1 to 10 ingredients",
// verified by "performing 100 searches using different ingredient combinations" (P1 3.2).
// Runs the real search pipeline (catalog, web, Nemotron) without the HTTP layer and login, and prints a report.
// Run with: npm run measure            (100 searches)
//           npm run measure -- 20      (20 searches)
// The searches are spaced out (PAUSE_MS) to stay under the NVIDIA API's per-minute limit.
import { findRecipes } from "../search/index.js";
import { getCatalog } from "../catalog/index.js";
import { closeBrowser } from "../scraper/extract.js";
import { aiEnabled } from "../ai/nvidia.js";

const LIMIT_MS = 3000;
const PAUSE_MS = Number(process.env.PAUSE_MS ?? 4000);

// 1 to 10 ingredients, a mix of combinations in the seed list and ones that aren't, with and without preferences.
const INGREDIENTS = [
  "chicken", "rice", "egg", "spinach", "cheese", "pasta", "tomatoes", "garlic", "beef", "potatoes", "salmon", "lemon",
  "banana", "flour", "tofu", "broccoli", "oats", "milk", "onion", "butter", "carrots", "mushrooms", "bacon", "apples",
  "black beans", "corn", "shrimp", "bread", "zucchini", "sugar",
];
const PREFERENCES = [{}, { flavor: "spicy" }, { foodtype: "soup" }, { texture: "crispy" }, { flavor: "sweet" }, {}, {}];

// Deterministic pseudo-random choice, so every run measures the same 100 searches.
function random(seed) {
  let state = seed;
  return () => ((state = (state * 1103515245 + 12345) % 2147483648) / 2147483648);
}

export function buildSearches(count) {
  const next = random(3354);
  return Array.from({ length: count }, (_, i) => {
    const size = 1 + Math.floor(next() * (i % 4 === 0 ? 10 : 4)); // Mostly 1 to 4, some up to 10.
    const ingredients = [];
    while (ingredients.length < size) {
      const pick = INGREDIENTS[Math.floor(next() * INGREDIENTS.length)];
      if (!ingredients.includes(pick)) ingredients.push(pick);
    }
    return { ingredients, mode: next() < 0.2 ? "strict" : "flexible", ...PREFERENCES[i % PREFERENCES.length] };
  });
}

const percentile = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];

async function main(count) {
  const catalog = getCatalog();
  await catalog.init();
  console.log(`QR-01 measurement: ${count} searches, catalog ${catalog.size} recipes, AI ${aiEnabled() ? "on" : "off"}, ${new Date().toISOString()}`);

  const rows = [];
  for (const [i, params] of buildSearches(count).entries()) {
    const started = performance.now();
    let row;
    try {
      const { recipes, meta } = await findRecipes(params);
      row = { ms: Math.round(performance.now() - started), results: recipes.length, source: meta.source, judged: meta.ai.judged };
    } catch (error) {
      row = { ms: Math.round(performance.now() - started), results: 0, source: `error: ${error.message}`, judged: 0 };
    }
    rows.push({ ...row, params });
    console.log(
      `${String(i + 1).padStart(3)} ${String(row.ms).padStart(5)} ms ${row.ms <= LIMIT_MS ? "ok  " : "SLOW"} ${row.source.padEnd(12)} ` +
        `${String(row.results).padStart(2)} results, judged ${row.judged}  [${params.ingredients.join(", ")}] ${params.mode}` +
        `${params.flavor ? ` flavor=${params.flavor}` : ""}${params.foodtype ? ` foodtype=${params.foodtype}` : ""}${params.texture ? ` texture=${params.texture}` : ""}`,
    );
    await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
  }

  const times = rows.map((row) => row.ms).sort((a, b) => a - b);
  const within = rows.filter((row) => row.ms <= LIMIT_MS).length;
  const bySource = Object.groupBy(rows, (row) => row.source);
  console.log("\n| Measure | Value |\n| --- | --- |");
  console.log(`| Searches | ${rows.length} |`);
  console.log(`| Within 3 s | ${within} (${((within / rows.length) * 100).toFixed(0)}%), QR-01 needs 95% |`);
  console.log(`| Median / 95th percentile / max | ${percentile(times, 50)} / ${percentile(times, 95)} / ${times.at(-1)} ms |`);
  for (const [source, group] of Object.entries(bySource)) {
    const sorted = group.map((row) => row.ms).sort((a, b) => a - b);
    const ok = group.filter((row) => row.ms <= LIMIT_MS).length;
    console.log(`| Answered by ${source} | ${group.length} searches, ${ok} within 3 s, median ${percentile(sorted, 50)} ms |`);
  }
  console.log(`| Searches with 0 results | ${rows.filter((row) => row.results === 0).length} |`);
  console.log(`| Searches the AI judged | ${rows.filter((row) => row.judged > 0).length} |`);
  await findRecipes.idle();
}

try {
  await main(Number(process.argv[2]) || 100);
} finally {
  await closeBrowser();
}
