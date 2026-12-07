# Scraper design decisions and deviations from P1/P2

Each entry says what P1/P2 planned, what the code does now, and why. Use these for P3 section 3.3 (Deviations from the approved design), section 2.2 (dropped or deferred) and section 6 (limitations). IDs are stable, so the P3 document can cite them (for example "see SD-04").

| ID | Area | Deviates from P1/P2? |
| --- | --- | --- |
| SD-01 | Ingredient normalization on read, raw data kept | Yes, P2 Q1 / R2 |
| SD-02 | Head-noun matching rule for QR-03 | Refines P1 Q3 |
| SD-03 | Strict mode staples are a fixed list of whole names | Refines P1 1.3 |
| SD-04 | Plain HTTP fetch first, headless browser only as a fallback, one shared browser | Yes, P2 6.4 deployment |
| SD-05 | Skip video and social sites, run several queries per search | Refines P2 R6 |
| SD-06 | Failed pages and missing fields never fail a search | Implements P2 Q2 answer |
| SD-07 | In-memory recipe catalog with embeddings, Supabase plus a local file mirror | Yes, P2 ADR-02 / database design |

---

## SD-01: Normalize ingredients when reading them, store the raw lines

- **P2 said:** Q1 was answered as "each recipe links to normalized ingredient records, they are normalized when scraped", and the R2 mitigation was "a quick text-normalization step before saving".
- **Code does:** The scraper stores and returns the ingredient lines exactly as the site published them (`ingredients`). A parser (`backend/scraper/normalize.js`) turns each line into `{ raw, quantity, quantityMax, unit, name, note, optional }` whenever recipes are scored, and the API returns it as `parsedIngredients` next to the raw lines. There are no separate normalized ingredient tables.
- **Why:** The requirement for this component is to return raw scraped data without cleaning it, and to also extract measurements (FR-04). Keeping the raw line means nothing is lost if the parser is wrong. When the parser improves, every stored recipe benefits without re-scraping or migrating the database. Parsing is fast (well under 1 ms per recipe), so doing it on read costs nothing toward QR-01.
- **Cost:** The database can't run an exact ingredient query itself. Candidate recipes are found by a loose text or vector search, and the exact matching happens in Node (see SD-06).

## SD-02: A recipe line "uses" an ingredient only if the ingredient is the head of the line's name

- **P1 said:** Q3 assumed "a simple percentage based on how many user ingredients match the recipe". The old matcher checked whether the typed words appeared anywhere in the line.
- **Code does:** The typed ingredient must name the same thing as the line. It matches when it is the last words of the line's name ("chicken" in "rotisserie chicken"), or is followed only by a part word ("chicken thighs", "garlic cloves", "lemon juice", "cheddar cheese"). It does not match when followed by a product word ("garlic powder", "egg noodles", "chicken broth", "tomato paste"), or when it sits inside a known compound ("butter" in "peanut butter", "cream" in "cream cheese", "potato" in "sweet potato"). Synonyms (scallion = green onion, prawn = shrimp, courgette = zucchini and others) are mapped to one name first (assumption A1).
- **Why:** QR-03 requires 90% correct matches. The anywhere-in-the-line rule counts "garlic" as used by "garlic powder" and "butter" by "peanut butter", which are different ingredients to a cook.
- **Evidence:** Test T11 runs 100 hand-labelled comparisons (`backend/test/fixtures/qr03-comparisons.json`). The first run scored 96% and found defects D1 to D3 (see Testing.md). After the fixes it scores 100%.
- **Limits:** The part-word and compound lists are hand-written, so an unusual compound not on the list ("butter" vs "apple butter" is listed, "shea butter" is not) can still be matched wrongly. "Sugar" matches "brown sugar" on purpose (a variety of sugar), which a strict cook might disagree with.

## SD-03: Strict mode pantry staples are a fixed list of whole names

- **P1 said:** Strict mode recommends "only recipes that can be made using the ingredients the user has specified". The frontend says this means your ingredients plus water, oil, salt and pepper.
- **Code does:** A recipe line counts as a staple only if its whole cleaned name is on the staples list (water, salt, kosher salt, black pepper, olive oil, vegetable oil, cooking spray and so on). Lines marked optional, "for garnish" or "to taste", and section headings like "For the sauce:", never block a recipe.
- **Why:** The old rule found staple words anywhere, so "unsalted butter" passed because it contains "salt", "foil" because of "oil", and "red bell pepper" because of "pepper". Tests T12 to T15 cover this.
- **Cost:** A staple spelled in a way the list doesn't have ("Maldon salt") makes a strict-mode recipe drop out. That is the safe side to fail on, because strict mode promises the user has everything.

## SD-04: Plain HTTP fetch first, headless browser only as a fallback

- **P2 said:** 6.4 deploys headless Chromium (Playwright) for the scraper, and the old code opened every result page in a newly launched browser.
- **Code does:** `scrapeRecipe()` in `backend/scraper/extract.js` first requests the page with a plain HTTP `fetch` and reads its schema.org JSON-LD (`backend/scraper/jsonld.js`). Only if that fails (blocked, no JSON-LD, network error) does it open the page in Playwright, which also does the DOM fallback. The browser is launched once and shared by every search (`getBrowser()`), instead of once per search.
- **Why:** QR-01 (3 s). Measured on 7 Dec 2026 with three searches (chicken rice garlic, flour egg milk, pasta tomatoes garlic): the fetch path read 12 of 21 pages in 1.3 to 4 s, and the browser recovered 3 more but took 3 to 9 s. Launching Chromium per search added about a second.
- **Cost:** Two code paths to maintain, and sites that only render recipes with JavaScript always take the slow path. Playwright is still a dependency.

## SD-05: Skip video and social sites, and run several queries per search

- **P2 said:** R6 mitigation: "keep at least three target sites so losing one doesn't stop database population". There was one Tavily query per search.
- **Code does:** `searchMany()` in `backend/scraper/search.js` runs several queries at once (the AI agent writes them, see SD-08), merges the results taking one from each query in turn, and removes duplicates. URLs from YouTube, Facebook, Instagram, TikTok, Pinterest, Reddit, X and Amazon are dropped before scraping, because they never have readable recipe data. One failed query only logs a message; the search fails only if every query fails.
- **Why:** The S-01 spike kept only 1 to 3 of 10 pages, partly because video and social links used up results. Several queries reach more sites, which is the R6 mitigation.
- **Open question for P3 (Q5):** We don't check robots.txt or site terms yet. R6's "respect each site's robots.txt" mitigation is not done, see the limitations in Scraper.md.

## SD-06: Failed pages and missing fields never fail a search

- **P2 said:** Q2 answer: "parse schema.org recipe data, and reject records missing required fields".
- **Code does:** Every page returns either `{ recipe }` or `{ skipped: reason }` (for example "status 403", "timeout", "no recipe data", "not an html page"), and the reason is logged in the server console. The only required field is the ingredient list, since a recipe can't be matched without one. A missing title falls back to the page's `og:title` or `<title>`, then to "Recipe from site.com". Missing steps become `[]`, and the frontend says "See original recipe". Missing time, servings and rating are `null`. Each recipe lists what was missing in `missingFields`, so the client and P3 testers can see it.
- **Why:** This is the requirement "handle failed requests and missing recipe fields". Rejecting a recipe for having no steps would throw away usable results, because the link to the original still works.
- **Evidence:** Tests T25 to T30.

## SD-07: In-memory recipe catalog with embeddings, Supabase plus a local file mirror

- **P2 said:** ADR-02 is a stored recipe catalog searched instead of scraping. The database code (`db/recipes.js`) answered a search from Supabase with an `ilike` query, and only if 3 stored recipes used every ingredient.
- **Code does:** `backend/catalog/` loads every stored recipe into memory when the server starts. Searches run against that copy: an exact keyword pass (the same matcher as the scoring, SD-02) plus a vector pass over NVIDIA Nemotron embeddings (`nvidia/nemotron-3.5-embed-1b`, 2048 dimensions) of each recipe's title, description and ingredient names. That is the retrieval half of the RAG pipeline (SD-08). Recipes are saved to Supabase when it's configured and always mirrored to `backend/data/recipes.json`. If Supabase can't be reached at startup, the mirror is loaded instead. Embeddings are cached in `backend/data/embeddings.json`, keyed by model, so a restart doesn't re-embed everything.
- **Why:**
  - QR-01: a lookup in memory takes milliseconds. Embedding the user's query took 0.1 to 0.2 s when measured.
  - R1 (Supabase outage): with the local mirror, an outage no longer means every search scrapes live.
  - The keyword `ilike` search couldn't find recipes by meaning ("spicy", "soup"), which the preference filtering needs.
  - The Supabase table has no vector column (pgvector), and changing the shared schema needs the database owner. Keeping vectors in a local cache avoids a schema migration this close to the deadline.
- **Cost:** Memory grows with the catalog, about 10 KB per recipe for the vector. That's fine for thousands of recipes, not millions. Every server instance keeps its own copy. The `backend/data/` folder holds scraped third-party content, so it is git-ignored (P3 checklist: no unapproved third-party content in the repository). That means a fresh clone starts with an empty catalog until `npm run seed` is run (see Scraper.md). The Supabase table only stores the columns it already had, so rating, time and servings survive only in the local mirror.
- **Kept for the spike:** `findStoredRecipes()` in `db/recipes.js` is unchanged, so `spikes/S-01/measure.js` still runs.
