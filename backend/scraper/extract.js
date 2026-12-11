import { chromium } from "playwright";
import { cleanList, cleanText, pageTitle, recipeFromHtml, recipeFromScripts } from "./jsonld.js";

const FETCH_TIMEOUT_MS = 4000;
const PAGE_TIMEOUT_MS = 8000;
const BLOCKED_RESOURCES = ["image", "font", "stylesheet", "media"];
// A normal browser user agent. Many recipe sites refuse requests that look like scripts.
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

// One headless browser shared by every search. Launching Chromium takes about a second, too slow to do per search.
let browserPromise = null;
export function getBrowser() {
  browserPromise ??= chromium.launch().catch((error) => {
    browserPromise = null;
    throw error;
  });
  return browserPromise;
}

export async function closeBrowser() {
  const pending = browserPromise;
  browserPromise = null;
  if (pending) await (await pending).close().catch(() => {});
}

function hostTitle(url) {
  try {
    return `Recipe from ${new URL(url).hostname.replace(/^www\./, "")}`;
  } catch {
    return "Untitled recipe";
  }
}

// Fills in missing fields so every recipe has the same shape, and lists what was missing.
// Returns null when there are no ingredients, since a recipe without them can't be matched.
export function finishRecipe(recipe, url, fallbackTitle = "") {
  if (!recipe) return null;
  const ingredients = cleanList(recipe.ingredients);
  if (ingredients.length === 0) return null;

  const missingFields = [];
  let title = cleanText(recipe.title);
  if (!title) {
    missingFields.push("title");
    title = cleanText(fallbackTitle) || hostTitle(url);
  }
  const steps = cleanList(recipe.steps);
  if (steps.length === 0) missingFields.push("steps");

  return {
    title,
    url,
    ingredients,
    steps,
    totalMinutes: recipe.totalMinutes ?? null,
    servings: recipe.servings ?? null,
    rating: recipe.rating ?? null,
    text: recipe.text ?? "",
    missingFields,
  };
}

// Fast path: plain HTTP request and read the JSON-LD from the HTML, no browser.
// Returns { recipe } or { skipped: reason }.
export async function fetchRecipe(url, { fetchImpl = fetch, timeoutMs = FETCH_TIMEOUT_MS } = {}) {
  let response;
  try {
    response = await fetchImpl(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "text/html,application/xhtml+xml" },
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    return { skipped: error.name === "TimeoutError" ? "timeout" : `request failed (${error.message})` };
  }
  if (!response.ok) return { skipped: `status ${response.status}` };
  if (!/html/i.test(response.headers.get("content-type") ?? "html")) return { skipped: "not an html page" };

  let html;
  try {
    html = await response.text();
  } catch (error) {
    return { skipped: `read failed (${error.message})` };
  }
  const recipe = finishRecipe(recipeFromHtml(html), url, pageTitle(html));
  return recipe ? { recipe } : { skipped: "no recipe data" };
}

// When a page has no JSON-LD, take ingredients from li elements inside anything named like "ingredient",
// and steps from the longest ordered list.
async function fromDom(page) {
  return page.evaluate(() => {
    const textOf = (elements) => [...elements].map((element) => element.textContent.replace(/\s+/g, " ").trim());
    const ingredients = document.querySelectorAll(
      '[class*="ingredient" i] li, [id*="ingredient" i] li, li[class*="ingredient" i]',
    );
    const lists = [...document.querySelectorAll("ol")].map((list) => list.querySelectorAll("li"));
    const steps = lists.reduce((longest, list) => (list.length > longest.length ? list : longest), []);
    return {
      title: document.querySelector("h1")?.textContent.trim() ?? document.title,
      ingredients: [...new Set(textOf(ingredients))].filter(Boolean),
      steps: textOf(steps).filter(Boolean),
      text: document.querySelector('meta[name="description"]')?.content ?? "",
    };
  });
}

// Slow path: a real headless browser, for sites that block plain requests or build the page with JavaScript.
// Returns { recipe } or { skipped: reason }. Never throws, so one bad page can't fail a search.
export async function browserRecipe(url, { browser, timeoutMs = PAGE_TIMEOUT_MS } = {}) {
  let page;
  try {
    page = await (browser ?? (await getBrowser())).newPage({ userAgent: USER_AGENT });
    await page.route("**/*", (route) =>
      BLOCKED_RESOURCES.includes(route.request().resourceType()) ? route.abort() : route.continue(),
    );
    const response = await page.goto(url, { timeout: timeoutMs, waitUntil: "domcontentloaded" });
    if (response && !response.ok()) return { skipped: `status ${response.status()} in browser` };

    const scripts = await page.locator('script[type="application/ld+json"]').allTextContents();
    const raw = recipeFromScripts(scripts) ?? (await fromDom(page));
    const recipe = finishRecipe(raw, url, await page.title().catch(() => ""));
    return recipe ? { recipe } : { skipped: "no recipe data in browser" };
  } catch (error) {
    return { skipped: `browser failed (${error.message.split("\n")[0]})` };
  } finally {
    await page?.close().catch(() => {});
  }
}

// Tries the fast path first, then the browser if the page blocked us or had no recipe data.
export async function scrapeRecipe(url, { useBrowser = true, fetchImpl, browser } = {}) {
  const fast = await fetchRecipe(url, { fetchImpl });
  if (fast.recipe || !useBrowser) return fast;
  const slow = await browserRecipe(url, { browser });
  return slow.recipe ? slow : { skipped: `${fast.skipped}; ${slow.skipped}` };
}

// Kept for spikes/S-01: the old signature, returns the recipe or null.
export async function extractRecipe(browser, url) {
  const { recipe, skipped } = await browserRecipe(url, { browser });
  if (skipped) console.log(`Skipped, ${skipped}: ${url}`);
  return recipe ?? null;
}
