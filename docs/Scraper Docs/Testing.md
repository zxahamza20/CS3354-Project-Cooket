# Scraper testing record (for P3 section 4)

## How to run

```
cd backend
npm install
npm test
```

Uses Node's built-in test runner (`node --test`), so there are no extra test dependencies. Unit tests don't touch the network, so they need no API keys and give the same result offline.

## What we chose to test and why (P3 4.1)

| What could go wrong | How bad | What we did |
| --- | --- | --- |
| Typed ingredients don't match the recipe's wording (plurals, synonyms, "egg" vs "eggplant", "butter" vs "peanut butter") | High. Wrong match scores and wrong strict-mode results break QR-03 and FR-02 | 100-comparison QR-03 test set (T11), plus parser tests T1 to T10 |
| Strict mode lets through recipes needing things the user doesn't have | High. Breaks the strict-mode promise in P1 1.3 | T12 to T15, T18 |
| Measurements parsed wrongly | Medium. Wrong quantities shown (FR-04) | T1 to T6, T36 |
| A blocked page, timeout or recipe with missing fields crashes or fails the search | High. The user gets an error instead of the recipes that did work | T25 to T30, T34 |
| The AI invents recipes, is tricked by text on a website, or is down | High. Breaks CON-01, or every search fails | T47, T49, T52 to T58, T63 |
| Searches take longer than 3 s | High. QR-01 | T61, T72, plus the live measurement in QR-01.md |

## Test inventory and oracle sources (P3 4.3)

| ID | What it exercises | Oracle (expected result) | Source of the oracle |
| --- | --- | --- | --- |
| T1 | Plain line split | "2 cups all-purpose flour" gives 2, cup, "all purpose flour" | FR-04 |
| T2 | Fractions | ½ = 0.5, 1½ = 1.5, ¾ = 0.75, 1/3 = 0.333 | FR-04, arithmetic |
| T3 | Ranges | "2-3 tbsp" gives quantity 2, max 3, tablespoon | FR-04 |
| T4 | Abbreviations | "lb." is pound, "a pinch of" is quantity 1, unit pinch | FR-04 |
| T5 | Package sizes | "1 (14 oz) can" gives quantity 1, unit can, "14 oz" in the note | FR-04 |
| T6 | No quantity | "Salt and pepper to taste" keeps quantity null | FR-04, the "Return raw data" requirement (don't invent values) |
| T7 | Raw line kept | `raw` equals the input exactly | Requirement: return raw scraped data without cleaning |
| T8 | Headings | "For the sauce:" is a heading with no name | Requirement: handle missing recipe fields |
| T9 | Optional lines | "(optional)" and "for garnish" are flagged | P1 1.3 strict mode definition |
| T10 | Empty or missing lines | No throw, no match | Requirement: handle missing recipe fields |
| T11 | Match accuracy | At least 90% of 100 hand-labelled comparisons correct | QR-03 / QAS-03 (threshold and method taken from the requirement) |
| T12 | Staples allowed | salt, olive oil, water and "salt and pepper" are covered in strict mode | P1 1.3, frontend strict mode text |
| T13 | False staples | unsalted butter, foil, bell pepper and sesame oil are not staples | P1 1.3 |
| T14 | Parts vs products | chicken thighs covered by chicken, chicken broth not | P1 1.3, SD-02 |
| T15 | Optional and heading lines | Never block strict mode | P1 1.3 |
| T16 | matchScore | bread, peanut butter and jelly against a PB recipe gives 67, missing jelly | P1 Q3 assumption, Scraper.md example |
| T17 | Score bounds | 0 when none used, 100 when all used | P1 Q3 |
| T18 | Strict vs flexible | Omelette with butter dropped in strict, kept in flexible | P1 1.3 definitions |
| T19 | Ranking order | matchScore first, then preference fit | P1 1.1 (rank by match, then flavor, texture and type), FR-02 |
| T20 | Raw and parsed output | Raw lines unchanged, parsed quantity 1.5 cup, internal `text` hidden | FR-04, raw data requirement |
| T21 | JSON-LD fields | name, ingredients, steps, PT1H5M = 65 min, first yield, rating rounded to 4.8 | schema.org/Recipe property definitions, FR-04 |
| T22 | `@graph` and HowToSection | Recipe found inside @graph, steps from both sections in order | schema.org/Recipe (recipeInstructions accepts HowToSection) |
| T23 | HTML inside JSON-LD | Tags removed, `&frac12;` becomes ½, `&amp;` becomes & | HTML entity definitions, raw data requirement (words unchanged) |
| T24 | Invalid JSON-LD | Skipped, next valid block used | Requirement: handle missing or bad fields |
| T25 | Missing name and steps | Page title used, steps [], missingFields lists both | Requirement: handle missing fields, SD-06 |
| T26 | Missing name and page title | "Recipe from example.com" | SD-06 |
| T27 | No ingredients | Not a recipe (null) | P2 Q2 answer (reject records missing required fields) |
| T28 | 403, 404, network error, timeout | `{ skipped: reason }`, never throws | Requirement: handle failed requests, P2 R6 |
| T29 | PDF and non-recipe page | Skipped with a reason | Requirement: handle failed requests |
| T30 | Good page | Recipe with its URL and no missing fields | FR-02 |
| T31 | ISO 8601 durations | PT30M = 30, PT2H = 120, P1DT2H = 1560, empty is null | ISO 8601 duration format (schema.org totalTime) |
| T32 | Skipped hosts | YouTube and Facebook skipped, recipe sites kept, bad URL skipped | P2 R6, SD-05 |
| T33 | Query merging | Results taken in turn, duplicates and YouTube removed | SD-05 |
| T34 | Partial search failure | One bad query ignored, all bad rejects | Requirement: handle failed requests |
| T35 | Fallback query | "spicy chicken rice soup recipe" | P1 1.1 (search by ingredients plus flavor and food type) |
| T36 | Nested brackets, "tube" unit | Clean note "8 ounces", unit tube | FR-04 (regression for D5, D6) |
| T37 | "such as" / "like" | "cheese like colby" uses cheese | QR-03 (regression for D7) |
| T38 | Keyword retrieval | Chicken rice (2 matched) before fried rice (1), cake not returned | ADR-02, FR-02 |
| T39 | Vector retrieval | "spicy soup" finds the lentil soup with 0 ingredient matches | SD-07 (RAG retrieval design) |
| T40 | Embedding cache | Reused on restart, ignored for another model | SD-07 |
| T41 | Embedder down | Catalog still answers by keyword | R1-style degradation, SD-07 |
| T42 | add() | Same URL replaced, missing steps become [] and listed | SD-06 |
| T43 | File store | Recipes survive a restart | R1 mitigation |
| T44 | Supabase down at startup | Local mirror loaded | R1 mitigation ("app still works if the database fails") |
| T45 | Mirror merge | Mirror-only recipes kept, the mirror's rating preferred | SD-07 |
| T46 | Vector packing | Round trip exact, cosine(v, v) = 1 | Definition of cosine similarity |
| T47 | Model reply parsing | JSON inside code fences or prose parsed, no JSON throws | SD-08 (the agent must survive bad replies) |
| T48 | NVIDIA request format | temperature 0, system then user message, embeddings ordered by index | NVIDIA API (OpenAI-compatible) reference |
| T49 | NVIDIA error | Status 410 is thrown so the caller can fall back | SD-08 |
| T50 | Planner reply cleaning | Strings only, "recipe" added, duplicates and one-word queries dropped, at most 3 | SD-08 |
| T51 | Plain query first | Plain query, then the AI queries, no repeat | SD-08 (a bad plan can't lose the obvious search) |
| T52 | Planner failure | Falls back to the plain query, never throws | SD-08 |
| T53 | Unknown judge ids | Dropped, the AI can't add recipes | CON-01 |
| T54 | Judge value checks | fit clamped to 0..10, missing fit = 5, reason at most 120 chars | SD-08 |
| T55 | Batching | 5 recipes = 3 calls with batches of 2, a failed batch loses only its own recipes | SD-08 |
| T56 | Preference filter | keep:false removed, with preferences fit <= 4 removed too | Requirement: real preference filtering, SD-08 |
| T57 | Filter never empties | If all would be removed, none are | UC-01 4a (show the closest results), SD-08 |
| T58 | Prompt injection | One closing tag only, brackets stripped, text capped | SD-08, OWASP LLM01 (prompt injection) |
| T59 | Catalog answer | 3 full matches answered from the catalog, one background refresh, none inside cooldown | ADR-02, SD-09 |
| T60 | Live search | New recipe returned and stored | ADR-02, SD-09 |
| T61 | Time budget | Returns within budget + 150 ms with a 1.5 s page, slow page stored later | QR-01, SD-09 |
| T62 | AI filtering end to end | Cake removed for "soup", reason reported | Requirement: real preference filtering |
| T63 | AI down or off | Results still returned, preference words rank them | SD-08 fallback, R1-style degradation |
| T64 | Planner queries used | Both queries searched, dishes reported | SD-08 |
| T65 | Strict end to end | Quiche (pie crust) removed | P1 1.3 |
| T66 | Nothing found | Empty list, and recipes using none of the ingredients dropped | UC-01 4a |
| T67 | Web search throws | Stored results still returned | Requirement: handle failed requests |
| T68 | Bad requests | 400 messages for missing ingredients, bad mode, bad sort, over 20 ingredients | Scraper.md API contract, UC-01 2a |
| T69 | Request parsing | [brackets], duplicates removed, blank preferences ignored | Scraper.md API contract |
| T70 | Fractional timeout | Accepted | Regression for D8 |
| T71 | Kinds of ingredients, "&", pasta water | spaghetti covered by pasta, salt & pepper and pasta water are staples | P1 1.3, regression for D9 to D11 |
| T72 | Grace wait | Waits for the first usable recipe (about 0.9 s), never past the hard limit | SD-09 |
| T73 | sort=popular | Equal matches ordered by rating times log(count), unrated last, matchScore still first | FR-03, P2 Q7 assumption (site rating count) |
| T74 | Fit boundary | With preferences, fit 5 kept, fit 4 removed | SD-08 (below neutral is removed) |
| T75 | Stored-match boundary | 2 stored full matches is not enough, the web is searched | ADR-02 / Database.md rule of 3 (MIN_FULL_MATCHES) |
| T76 | No wait with partial matches | Returns within the budget when a stored recipe already uses some of the ingredients | QR-01, SD-09 (regression for D13) |
| T77 | Refresh threshold | No background search when 10 full matches are stored | SD-09 |
| T78 | Strict never waits past budget | Returns within the budget | QR-01, SD-09 |

The QR-03 labels in `backend/test/fixtures/qr03-comparisons.json` were written by hand from the definition at the top of that file before the matcher was run against them. They are an oracle from the requirement, not from the code.

## Results (P3 4.4 and 4.5)

- 78 tests, 78 passing, 0 failing (`npm test`, about 3 s, offline).
- Coverage (`node --test --experimental-test-coverage "test/**/*.test.js"`, 7 Dec 2026): **90.9% of lines, 90.5% of branches, 88.2% of functions** across backend files. Lowest: `db/recipes.js` 31% and `auth/requireUser.js` 15% (Supabase calls, not configured in tests), and `scraper/extract.js` 60% (the Playwright browser path is not unit tested).
- Tests with no assertion: 0. Tests that only assert "nothing threw": 0.
- Reading of the pair: the high coverage and the lack of assertion-free tests mean most matching, parsing and pipeline logic is run and checked against an oracle from P1/P2, but the coverage says nothing about the real network, real websites, Supabase or the real Nemotron model, which are all replaced by fakes (see D8).

## Defects the tests found (P3 4.4)

| ID | Found by | Defect | Fix |
| --- | --- | --- | --- |
| D1 | T11 (first run 96%) | "cheddar" didn't match "cheddar cheese", and "parmesan" didn't match "Parmesan cheese" | Treat "cheese" after a variety as a category word |
| D2 | T11 | Synonyms "confectioners' sugar" and "bicarbonate of soda" never fired, because the synonym keys weren't cleaned the same way as the text (plurals, "of" dropped) | Clean synonym keys with the same function as the text |
| D3 | T4, after the D2 fix | Cleaning the key "minced beef" gave "beef", so every "beef" turned into "ground beef" ("ground ground beef") | Drop that synonym and skip any key that is part of its own target |
| D4 | T11, after the D1 fix | Making the compound check stricter made "egg yolk" and "egg white" stop matching "egg" | Removed them from the compound list, they are parts of an egg |

| D5 | Manual end-to-end run (egg, spinach, cheese) | "((8 ounces))" left "(8 ounces" in the note | Remove innermost brackets repeatedly, test T36 |
| D6 | Same run | "1 tube crescent rolls" didn't read "tube" as a unit | Added tube and box units, test T36 |
| D7 | Same run | "cheese like colby or sharp cheddar" didn't count as using cheese | "such as" and "like" start a note, test T37 |

| D8 | Real end-to-end run (not caught by the fake-AI tests) | `AbortSignal.timeout()` rejects a fractional number of milliseconds, and the time left in a search is a fraction, so every AI judge call failed silently and searches fell back to non-AI ranking | Round the time down, test T70 |
| D9 | Real strict-mode run (pasta, tomatoes, garlic gave 0 results) | "spaghetti" wasn't covered by "pasta" | Kinds of pasta and cheese map to the general name, test T71 |
| D10 | Same run | "Salt & pepper" wasn't a staple ("&" was dropped, not read as "and") | "&" becomes "and", test T71 |
| D11 | Same run | "reserved pasta water" wasn't a staple | "reserved" is a descriptor, pasta water is a staple, test T71 |
| D12 | Real cold search (beef, potatoes) | A first-ever search returned 0 recipes in 1.4 s, because no page finished before the cut-off | Grace wait for the first full match (SD-09), test T72 |

| D13 | QR-01 run 1 (48% within 3 s) | The grace wait waited for a recipe using every ingredient, which random 4 to 10 ingredient combinations never have, so 50 searches sat at the 7 s limit despite having partial matches | Wait only when nothing usable is found, limit 5 s, test T76 |
| D14 | QR-01 run 1 (Node warning) | Background scrapes used `setTimeout(Infinity)`, which Node clamps to 1 ms, so "wait for everything" didn't wait | Don't use a timer when the cut-off is infinite |
| D15 | QR-01 run 2 (88%) | Strict searches with nothing usable waited 4 s for results that almost never came | Strict mode waits only inside the budget, test T78 |

## What this suite can't catch (P3 4.6, draft)

The QR-03 set is 100 lines we picked ourselves. After fixing D1 to D4 it scores 100%, so it now partly reflects the matcher it was used to tune. A fresh set from real scraped pages would give an honest accuracy figure. Compounds that aren't on the hand-written list ("shea butter", "rice paper") would be matched wrongly and no test would notice.

The AI tests replace Nemotron with fakes, so they check what our code does with a reply (validation, fallbacks, filtering), not whether the model's judgement is right. Nobody has hand-labelled whether "Spicy Chicken and Rice Bowl" fits "soup". D8 shows the cost: a bug in the real API call, which every fake bypassed, disabled the AI judge entirely, and every test still passed. The live runs in QR-01.md are the only check on the real model. Timing tests use small budgets on the local machine. They show the deadline logic works, not that the real network meets 3 s.
