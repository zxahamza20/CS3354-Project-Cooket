# Webscraper and AI agent docs

The recipe finder: it takes the user's ingredients and preferences, finds real recipes on recipe websites, and ranks and filters them with an AI agent (NVIDIA Nemotron). It never writes recipes itself (CON-01).

Other documents in this folder:

- [Decisions.md](Decisions.md): every design decision and deviation from P1/P2 (SD-01 to SD-10), for P3 section 3.3.
- [Testing.md](Testing.md): test inventory with oracle sources, defects found, and limits, for P3 section 4.
- [QR-01.md](QR-01.md): the measured search times against the 3 second requirement.
- [P3-Notes.md](P3-Notes.md): ready-to-use rows for the P3 component inventory, traceability matrix, limitations and demo plan.

## Setup

Node 22.9 or newer. In `backend/.env.local` (never commit it):

```
TAVILY_API_KEY=your-key-here        # required: web search (free at tavily.com)
NVIDIA_API_KEY=nvapi-your-key-here  # the AI agent (free at build.nvidia.com); without it searches use the non-AI path
SUPABASE_URL=...                    # login and shared recipe storage, see docs/Database.md
SUPABASE_SECRET_KEY=...
```

Then in `backend`:

```
npm install
npx playwright install chromium   # browser for pages that block plain requests, a big download
npm run check-env                 # shows which keys are set, never their values
npm run seed                      # optional, fills the recipe catalog (about 5 minutes, uses about 100 Tavily searches)
npm start
```

Use `npm start`, not `node server.js`, or the keys aren't loaded. On start the server logs whether the AI agent is on and how many recipes are in the catalog.

Optional settings: `NVIDIA_CHAT_MODEL` (default `nvidia/nemotron-3.5-bolt-e4b`), `NVIDIA_EMBED_MODEL` (default `nvidia/nemotron-3.5-embed-1b`), `AI_DISABLED=true` to switch the agent off, `SEARCH_BUDGET_MS` (2800), `SEARCH_HARD_LIMIT_MS` (5000), `CATALOG_DIR` (where the local catalog lives, default `backend/data/`).

### Other commands

| Command | What it does |
| --- | --- |
| `npm test` | Runs the 78 unit and pipeline tests, offline with no keys needed |
| `npm run seed` | Scrapes 24 common ingredient combinations into the catalog. `npm run seed -- 5` does only the first 5 |
| `npm run measure` | QR-01 check: 100 real searches, prints the share within 3 s. `npm run measure -- 20` does 20 |
| `npm run check-env` | Lists which keys the backend can see |

## API format

```
GET /api/webscrape?ingredients=[ingredients]&mode=[flexible|strict]&sort=[best|popular]&flavor=[..]&foodtype=[..]&texture=[..]
Authorization: Bearer <Supabase access token>
```

Ingredients are comma separated (at most 20, each cut to 80 characters). `mode` defaults to flexible and `sort` to best. flavor, foodtype and texture are optional. Login is required (FR-09, ADR-03).

Example: `api/webscrape?ingredients=chicken,rice&flavor=spicy&foodtype=soup`

## Response format

```json
{
  "count": 1,
  "recipes": [
    {
      "title": "Spicy Chicken and Rice Soup",
      "url": "https://example.com/spicy-chicken-rice-soup",
      "ingredients": ["1 ½ cups long grain rice", "2 boneless skinless chicken breasts", "Salt and pepper to taste"],
      "steps": ["Bring the broth to a boil...", "..."],
      "parsedIngredients": [
        { "raw": "1 ½ cups long grain rice", "quantity": 1.5, "quantityMax": null, "unit": "cup", "name": "long grain rice", "note": "", "optional": false },
        { "raw": "2 boneless skinless chicken breasts", "quantity": 2, "quantityMax": null, "unit": null, "name": "chicken breast", "note": "", "optional": false },
        { "raw": "Salt and pepper to taste", "quantity": null, "quantityMax": null, "unit": null, "name": "salt and pepper", "note": "to taste", "optional": false }
      ],
      "matchScore": 100,
      "matched": ["chicken", "rice"],
      "missing": [],
      "extraIngredients": ["chicken broth", "jalapeno"],
      "totalMinutes": 45,
      "servings": "6",
      "rating": { "value": 4.8, "count": 212 },
      "missingFields": [],
      "ai": { "fit": 10, "keep": true, "reason": "Spicy soup with chicken and rice, matches both preferences" }
    }
  ],
  "meta": {
    "source": "catalog",
    "ai": {
      "enabled": true,
      "judged": 10,
      "filteredOut": [{ "title": "Chicken Fried Rice", "reason": "Fried rice is not a soup" }],
      "queries": [],
      "dishes": []
    },
    "catalogSize": 412,
    "pagesScraped": 0,
    "timings": { "embedded": 160, "retrieved": 170, "judged": 1210, "total": 1215 }
  }
}
```

- `ingredients` and `steps` are the raw scraped data, exactly as the site published them (only HTML tags are removed). `parsedIngredients` is the cleaned view of the same lines, in the same order: measurement (`quantity`, `quantityMax` for ranges, `unit`), the cleaned `name`, and a `note` for brackets, "to taste" and so on. `quantity` is `null` when the line has none. Nothing is guessed. Headings like "For the sauce:" have `"heading": true`.
- `matchScore` is the percentage of the user's ingredients the recipe uses (P1 Q3). `matched` and `missing` are the user's ingredients the recipe does and doesn't use. `extraIngredients` is what the recipe needs beyond them (pantry staples and optional lines aren't counted).
- `totalMinutes`, `servings` and `rating` are `null` when the site didn't publish them. `missingFields` lists the core fields the page lacked ("title", "steps").
- `ai` is only there when Nemotron judged the recipe: `fit` 0 to 10 against the preferences, and the reason.
- `meta.source` is `catalog` (answered from stored recipes), `live` (scraped now), or `catalog+live`. `meta.ai.filteredOut` lists recipes the agent removed for contradicting the preferences, with its reason.

Errors come back as `{ "error": "..." }`:

- 400: ingredients missing or empty, more than 20 ingredients, mode not strict or flexible, sort not best or popular
- 401: not signed in, or the session expired. 503: login isn't set up on the server
- 502: the search itself failed (rare, see below). The server console says why
- No recipes found isn't an error, it's a 200 with count 0

## How a search works

Code is in `backend/`. The steps are in `search/findRecipes.js`:

```
request ─► routes/webscrape.js (check input, login)
          └► search/findRecipes.js
               1. ai/nvidia.js embed(query) ─► catalog/catalog.js retrieve()      [RAG: retrieval]
               2. fewer than 3 stored recipes use every ingredient?
                    yes ─► scraper/search.js searchMany(plain query + ai/agent.js planQueries())
                           ─► scraper/extract.js scrapeRecipe() for each page (fetch, else headless browser)
                           ─► catalog.add()  (pages still loading finish in the background)
               3. ai/agent.js judgeRecipes(top 10)                                  [RAG: augmented judging]
                  ─► applyJudgements(): drop recipes that contradict the preferences
               4. scraper/score.js rankRecipes(): matchScore, then AI fit (or site rating with sort=popular)
```

| Folder / file | Job |
| --- | --- |
| `scraper/search.js` | Tavily web search, several queries merged, video and social sites skipped |
| `scraper/extract.js` | Gets one page: plain HTTP first, headless Chromium (Playwright) if blocked. Fills in missing fields. Never throws |
| `scraper/jsonld.js` | Reads the schema.org Recipe JSON-LD in a page (name, ingredients, steps, time, servings, rating) |
| `scraper/normalize.js` | Splits an ingredient line into quantity, unit, name and note, and decides whether a line uses or covers an ingredient |
| `scraper/score.js` | matchScore, strict mode, popularity, ranking, the response shape |
| `catalog/` | Every recipe found so far, in memory, saved to Supabase and a local file, with Nemotron embeddings |
| `ai/nvidia.js` | Calls NVIDIA's API (chat and embeddings) with time limits |
| `ai/prompts.js` | The prompts |
| `ai/agent.js` | Query planning, judging, checking the model's replies, preference filtering |
| `search/findRecipes.js` | The pipeline and its time budget |
| `scripts/` | seed, measure (QR-01), check-env |

### The AI agent (NVIDIA Nemotron)

Two Nemotron models through NVIDIA's hosted API:

1. **Planning (prompt engineering).** `nemotron-3.5-bolt-e4b` gets the ingredients, mode and preferences, and returns up to 3 dish ideas and 3 search queries as JSON. The plain ingredient query always runs as well. This replaced the `// temp until LLM` query builder.
2. **Retrieval.** `nemotron-3.5-embed-1b` turns each stored recipe (title, description, ingredient names) and each search into a vector. Stored recipes using the ingredients are ordered by how close they are in meaning to the search, so "spicy soup" recipes come first for a spicy soup search.
3. **Augmented judging.** The top 10 candidates go into the judge prompt as context. For each one Nemotron returns a fit score (0 to 10), keep or drop, and a short reason. Recipes that contradict the preferences (keep false, or fit 4 or below when preferences were given) are filtered out, unless that would leave nothing. Flavor, food type and texture now filter and rank results, where before they only broke ties.

The AI can reorder and remove recipes but can't add one or change one: it only refers to recipes by the number it was shown, and replies are checked in code. If the API is slow, down, out of quota, or the key is missing, every step falls back (plain query, keyword retrieval, preference words for ranking) and the search still works. Details and measurements are in Decisions.md SD-08 to SD-10.

### Extraction

If a page has schema.org Recipe JSON-LD, it's used (also inside `@graph`, and with HowToSection steps). Otherwise the browser path takes ingredients from `li` elements inside anything with a class or id containing "ingredient", and steps from the longest `ol`. A page with no ingredients isn't a recipe and is skipped. Every skipped page is logged with a reason, for example `Skipped, status 403: https://...`.

### Matching (QR-03)

`normalize.js` compares the user's ingredient with the cleaned name of each line. Plurals, accents and synonyms (scallion = green onion, prawn = shrimp, courgette = zucchini and more) are handled. The ingredient must name the same thing: "chicken" matches "chicken thighs" but not "chicken broth", "egg" doesn't match "eggplant" or "egg noodles", and "butter" doesn't match "peanut butter". Strict mode allows the user's ingredients, pantry staples (water, salt, pepper, cooking oils), optional and garnish lines, and specific kinds of a general ingredient (spaghetti counts as pasta). The 100-comparison QR-03 test set scores 100%, see Testing.md.

## Current limitations

- **Searches meet 3 s, but by returning what's ready.** In the 100-search QR-01 test all 100 finished within 3 s (catalog answers about 1.4 s, live searches about 2.4 s), see QR-01.md. A live search returns the recipes finished in time, and the rest are stored for next time. A flexible search with nothing usable in the catalog waits for its first recipe, up to 5 s. Seeding the catalog makes this rare.
- **The catalog is local per machine.** `backend/data/` isn't committed (scraped third-party content), so a fresh clone starts empty until `npm run seed` runs or searches fill it. Supabase stores the recipes, but its table has no column for embeddings, rating or time (SD-07).
- **Many sites block us.** Cloudflare 403s and pages without recipe data are skipped. About 12 to 15 of 20 pages gave a recipe in testing. robots.txt isn't checked yet (R6 mitigation not done).
- **The AI's judgement isn't verified against labelled data.** Tests check our handling of its replies, not that its opinions are right. It sees at most 10 recipes per search. NVIDIA's free tier has a per-minute request limit, and each search uses up to 7 calls. When limited, searches fall back to non-AI ranking.
- **Matching lists are hand-written.** Synonyms, compounds ("peanut butter"), part words ("thigh", "clove") and staples are lists in `normalize.js`. Anything not on them can be matched wrongly. "Sugar" matches "brown sugar" on purpose.
- **Strict mode rarely finds recipes for more than one ingredient.** Real recipes almost always add an aromatic, herb or broth, so "chicken, rice" in strict mode returned nothing even with about 2,500 stored recipes. It works best with single ingredients and short lists. The page suggests switching to Flexible when strict finds nothing.
- **Units aren't converted.** Measurements are shown in the site's units (FR-04 asks for "any measurement quantities"; P2 Q6 is still open).
- **matchScore ignores extra ingredients** (P1 Q3), so a recipe that uses all your ingredients scores 100 even if it needs 10 more. `extraIngredients` shows them, and strict mode excludes them.
