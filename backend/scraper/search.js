const SEARCH_URL = "https://api.tavily.com/search";
const MAX_RESULTS = 10;
const SEARCH_TIMEOUT_MS = 5000;

// Sites with no recipe data we can read (videos, social posts, image boards). Skipping them saves a wasted scrape.
const SKIPPED_HOSTS = [
  "youtube.com", "youtu.be", "facebook.com", "instagram.com", "tiktok.com", "pinterest.com", "reddit.com",
  "x.com", "twitter.com", "amazon.com", "quora.com",
];

export function isSkippedHost(url) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    return SKIPPED_HOSTS.some((skipped) => host === skipped || host.endsWith(`.${skipped}`));
  } catch {
    return true; // Not a valid URL.
  }
}

// The query used when the AI agent is unavailable: ingredients plus any food type and flavor.
export function buildQuery(ingredients, { flavor, foodtype } = {}) {
  return [flavor, ...ingredients, foodtype, "recipe"].filter(Boolean).join(" ");
}

// One Tavily search. Returns result URLs, minus sites we can't read.
export async function searchRecipes(query, { fetchImpl = fetch, maxResults = MAX_RESULTS } = {}) {
  const apiKey = process.env.TAVILY_API_KEY;
  if (!apiKey) {
    throw new Error("TAVILY_API_KEY is not set, add it to backend/.env.local");
  }

  const response = await fetchImpl(SEARCH_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, max_results: maxResults }),
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`Tavily search failed with status ${response.status}`);
  }

  const { results = [] } = await response.json();
  return results.map((result) => result.url).filter((url) => url && !isSkippedHost(url));
}

// Runs several queries at once and merges the URLs, taking one from each query in turn so no single
// query crowds out the others. Fails only if every query fails.
export async function searchMany(queries, options = {}) {
  const settled = await Promise.allSettled(queries.map((query) => searchRecipes(query, options)));
  const lists = settled.filter((result) => result.status === "fulfilled").map((result) => result.value);
  if (lists.length === 0) {
    throw settled[0]?.reason ?? new Error("No search queries");
  }
  for (const failed of settled.filter((result) => result.status === "rejected")) {
    console.log(`A search query failed: ${failed.reason.message}`);
  }

  const urls = [];
  for (let i = 0; lists.some((list) => i < list.length); i++) {
    for (const list of lists) {
      if (i < list.length && !urls.includes(list[i])) urls.push(list[i]);
    }
  }
  return urls;
}
