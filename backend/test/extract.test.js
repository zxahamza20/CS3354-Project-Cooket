// Extraction and search. Oracles: the requirement list for this component (extract names, ingredients,
// measurements and instructions; handle failed requests and missing fields), the schema.org Recipe definition
// (https://schema.org/Recipe), and P2 R6 (sites that block or have no data are skipped, not fatal).
// All HTML here is synthetic, written for the tests.
import { test } from "node:test";
import assert from "node:assert/strict";
import { durationMinutes, recipeFromHtml } from "../scraper/jsonld.js";
import { fetchRecipe, finishRecipe } from "../scraper/extract.js";
import { buildQuery, isSkippedHost, searchMany } from "../scraper/search.js";

const page = (jsonld, head = "") =>
  `<html><head>${head}<script type="application/ld+json">${JSON.stringify(jsonld)}</script></head><body></body></html>`;

const recipeNode = {
  "@type": "Recipe",
  name: "Garlic Rice",
  recipeIngredient: ["1 cup rice", "2 cloves garlic"],
  recipeInstructions: [{ "@type": "HowToStep", text: "Cook the rice." }, { "@type": "HowToStep", text: "Add garlic." }],
  totalTime: "PT1H5M",
  recipeYield: ["4", "4 servings"],
  aggregateRating: { ratingValue: "4.76", ratingCount: "120" },
};

const fakeFetch = (status, body, contentType = "text/html") => async () =>
  new Response(body, { status, headers: { "content-type": contentType } });

test("T21 schema.org: name, ingredients and instructions are read from JSON-LD", () => {
  const recipe = recipeFromHtml(page(recipeNode));
  assert.equal(recipe.title, "Garlic Rice");
  assert.deepEqual(recipe.ingredients, ["1 cup rice", "2 cloves garlic"]);
  assert.deepEqual(recipe.steps, ["Cook the rice.", "Add garlic."]);
  assert.equal(recipe.totalMinutes, 65);
  assert.equal(recipe.servings, "4");
  assert.deepEqual(recipe.rating, { value: 4.8, count: 120 });
});

test("T22 schema.org: a Recipe nested in @graph, and HowToSection steps, are found", () => {
  const graph = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebPage", name: "page" },
      {
        "@type": ["Recipe", "NewsArticle"],
        name: "Soup",
        recipeIngredient: ["1 onion"],
        recipeInstructions: [
          { "@type": "HowToSection", name: "Base", itemListElement: [{ "@type": "HowToStep", text: "Chop." }] },
          { "@type": "HowToSection", name: "Finish", itemListElement: [{ "@type": "HowToStep", text: "Simmer." }] },
        ],
      },
    ],
  };
  const recipe = recipeFromHtml(page(graph));
  assert.equal(recipe.title, "Soup");
  assert.deepEqual(recipe.steps, ["Chop.", "Simmer."]);
});

test("T23 HTML tags and entities inside JSON-LD strings are removed, the words are kept", () => {
  const recipe = recipeFromHtml(page({ ...recipeNode, recipeIngredient: ["1 &frac12; cups <b>flour</b>", "salt &amp; pepper"] }));
  assert.deepEqual(recipe.ingredients, ["1 ½ cups flour", "salt & pepper"]);
});

test("T24 invalid JSON-LD is skipped and the next valid block is used", () => {
  const html = `<script type="application/ld+json">{ broken</script>${page(recipeNode)}`;
  assert.equal(recipeFromHtml(html).title, "Garlic Rice");
});

test("T25 missing fields: no name falls back to the page title, no steps gives [] and both are listed", () => {
  const raw = recipeFromHtml(page({ "@type": "Recipe", recipeIngredient: ["2 eggs"] }));
  const recipe = finishRecipe(raw, "https://example.com/eggs", "Eggs Page");
  assert.equal(recipe.title, "Eggs Page");
  assert.deepEqual(recipe.steps, []);
  assert.deepEqual(recipe.missingFields, ["title", "steps"]);
  assert.equal(recipe.rating, null);
  assert.equal(recipe.totalMinutes, null);
});

test("T26 missing fields: no name and no page title uses the site name", () => {
  const recipe = finishRecipe({ ingredients: ["2 eggs"] }, "https://www.example.com/x");
  assert.equal(recipe.title, "Recipe from example.com");
});

test("T27 a page without ingredients is not a recipe", () => {
  assert.equal(finishRecipe({ title: "About us", ingredients: [] }, "https://example.com"), null);
  assert.equal(recipeFromHtml("<html><body>No data</body></html>"), null);
});

test("T28 failed requests: HTTP errors, network errors and timeouts are skipped with a reason, never thrown", async () => {
  assert.deepEqual(await fetchRecipe("https://x.test", { fetchImpl: fakeFetch(403, "denied") }), { skipped: "status 403" });
  assert.deepEqual(await fetchRecipe("https://x.test", { fetchImpl: fakeFetch(404, "") }), { skipped: "status 404" });

  const networkError = async () => { throw new TypeError("fetch failed"); };
  assert.match((await fetchRecipe("https://x.test", { fetchImpl: networkError })).skipped, /request failed/);

  const timeout = async () => { throw Object.assign(new Error("timed out"), { name: "TimeoutError" }); };
  assert.deepEqual(await fetchRecipe("https://x.test", { fetchImpl: timeout }), { skipped: "timeout" });
});

test("T29 failed requests: non-HTML responses and pages without recipe data are skipped", async () => {
  const pdf = await fetchRecipe("https://x.test/a.pdf", { fetchImpl: fakeFetch(200, "%PDF", "application/pdf") });
  assert.deepEqual(pdf, { skipped: "not an html page" });
  const blog = await fetchRecipe("https://x.test", { fetchImpl: fakeFetch(200, "<html>blog</html>") });
  assert.deepEqual(blog, { skipped: "no recipe data" });
});

test("T30 a good page comes back as a recipe with its URL", async () => {
  const { recipe } = await fetchRecipe("https://x.test/rice", { fetchImpl: fakeFetch(200, page(recipeNode)) });
  assert.equal(recipe.url, "https://x.test/rice");
  assert.equal(recipe.title, "Garlic Rice");
  assert.deepEqual(recipe.missingFields, []);
});

test("T31 ISO 8601 durations", () => {
  assert.equal(durationMinutes("PT30M"), 30);
  assert.equal(durationMinutes("PT2H"), 120);
  assert.equal(durationMinutes("P1DT2H"), 1560);
  assert.equal(durationMinutes(""), null);
  assert.equal(durationMinutes(undefined), null);
});

test("T32 R6: video and social sites are skipped before scraping", () => {
  assert.equal(isSkippedHost("https://www.youtube.com/watch?v=1"), true);
  assert.equal(isSkippedHost("https://m.facebook.com/post"), true);
  assert.equal(isSkippedHost("https://www.allrecipes.com/recipe/1"), false);
  assert.equal(isSkippedHost("not a url"), true);
});

test("T33 several queries are merged in turn, duplicates removed, skipped hosts dropped", async () => {
  process.env.TAVILY_API_KEY ??= "test-key";
  const results = {
    a: ["https://a.test/1", "https://shared.test/x", "https://www.youtube.com/v"],
    b: ["https://b.test/1", "https://shared.test/x", "https://b.test/2"],
  };
  const fetchImpl = async (_url, { body }) =>
    Response.json({ results: results[JSON.parse(body).query].map((url) => ({ url })) });
  const urls = await searchMany(["a", "b"], { fetchImpl });
  assert.deepEqual(urls, ["https://a.test/1", "https://b.test/1", "https://shared.test/x", "https://b.test/2"]);
});

test("T34 one failing query doesn't fail the search, all failing does", async () => {
  process.env.TAVILY_API_KEY ??= "test-key";
  const fetchImpl = async (_url, { body }) =>
    JSON.parse(body).query === "bad" ? new Response("", { status: 500 }) : Response.json({ results: [{ url: "https://ok.test" }] });
  assert.deepEqual(await searchMany(["bad", "good"], { fetchImpl }), ["https://ok.test"]);
  await assert.rejects(searchMany(["bad"], { fetchImpl }), /status 500/);
});

test("T35 fallback query includes preferences", () => {
  assert.equal(buildQuery(["chicken", "rice"], { flavor: "spicy", foodtype: "soup" }), "spicy chicken rice soup recipe");
  assert.equal(buildQuery(["egg"]), "egg recipe");
});
