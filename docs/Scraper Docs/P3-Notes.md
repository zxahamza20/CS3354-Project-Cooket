# P3 notes for the recipe finder (scraper + AI agent)

Material ready to copy into the P3 template, covering the recipe finder only (search, scraping, matching, AI agent, catalog). Login, favorites and the rest of the frontend belong to their owners' rows. Commit hashes are on branch `webscraperV2`. Check them against `git log` before submitting, because a rebase or squash-merge changes them.

| Commit | What it holds |
| --- | --- |
| c858385 | Ingredient parsing and normalization, QR-03 test set, tests T1 to T20 |
| 6e51cda | Fetch-first extraction, browser fallback, multi-query search, failure and missing-field handling, T21 to T37 |
| 34a52eb | Recipe catalog, Nemotron embeddings, local fallback store, T38 to T49 |
| 7241cd4 | Nemotron agent (planning, RAG judging, preference filtering), search pipeline with time budget, T50 to T72 |
| 7a48db0 | Frontend: AI fit and reasons, measurements, sort by popularity |
| 6670e02 | Seed and QR-01 measurement scripts, docs |

## 2.1 Delivered scope (recipe finder rows)

| Req ID | Requirement, in one line | Delivered? |
| --- | --- | --- |
| FR-01 | Users input ingredients in the search tab | Yes |
| FR-02 | Returns multiple recipes made with the user's ingredients | Yes |
| FR-03 (COULD) | Sort by popular recipes | Partly: sort=popular uses the source site's rating (P2 Q7 assumption). Only recipes whose site publishes a rating are affected |
| FR-04 | Accurate measurements in any measurement quantities | Partly: quantities and units are extracted and shown as published. No unit conversion (P2 Q6 open) |
| QR-01 | 3 s for 95% of searches | Yes on the 100-search test: 100% within 3 s, median 2.3 s (QR-01.md, run 3). Caveat: first searches on an empty catalog can take up to 5 s |
| QR-03 | 90% of ingredient matches correct | Yes on our 100-comparison set (T11). Honest caveat in Testing.md |
| CON-01 | Retrieve, never generate, recipes | Yes: the AI only plans searches and judges retrieved recipes, and code rejects ids it wasn't shown (T53) |

## 2.2 Dropped or deferred

| Req ID | What | Why, and what we did instead |
| --- | --- | --- |
| FR-04 (part) | Unit conversion | Units are shown as the site wrote them. Converting needs ingredient densities (cups of flour to grams). P2 Q6 never settled which units, so we kept the source's units rather than risk wrong numbers |
| R6 mitigation (part) | robots.txt and site-terms check | Not built. We skip sites that block us and video or social sites, and send at most one request per page |
| P2 Q1 answer | Normalized ingredient tables | Normalized on read instead (SD-01), with the raw lines kept |

## 3.2 Component inventory (recipe finder components from P2 6.3)

| Component (P2 6.3) | What it does | Where the code is | State |
| --- | --- | --- | --- |
| Search API | Checks the session and input, runs the search, returns ranked recipes | `backend/routes/webscrape.js`, `backend/search/findRecipes.js` | Complete |
| Recipe Finder | Finds candidate pages (Tavily) and extracts title, ingredients, steps, time, servings, rating | `backend/scraper/search.js`, `extract.js`, `jsonld.js` | Complete |
| Match Scorer | Strict or flexible mode, ingredient matching, measurements, ranking | `backend/scraper/normalize.js`, `score.js` | Complete |
| Recipe catalog (RecipeCatalog in P2 5.1 / 9.1) | Stores found recipes, retrieves them by ingredient and by meaning | `backend/catalog/`, `backend/db/recipes.js` | Replaced: in-memory with Supabase and file stores, see SD-07 |
| AI agent (new, not in P2 6.3) | Plans search queries, judges and filters recipes against preferences (Nemotron) | `backend/ai/` | Complete. New component, see SD-08 and SD-10. It answers to P1 plan item "LLM Recommendation" and P1 1.1 (rank by flavor, texture and type) |

## 3.3 Deviations from the approved design

| What the design said | What the code does | Why, and who decided |
| --- | --- | --- |
| P2 6.4: Playwright headless Chromium scrapes each page | Plain HTTP fetch first, browser only as a fallback, one shared browser (SD-04) | QR-01: fetch read 12 of 21 pages in 1.3 to 4 s, the browser took up to 9 s. Krish (scraper owner) |
| P2 Q1: ingredients normalized into records when scraped | Raw lines stored, parsed on read and returned next to the raw data (SD-01) | Requirement to return raw data, and the parser can improve without re-scraping. Krish |
| ADR-02: catalog searched with a database query | In-memory catalog with embeddings, Supabase plus a local mirror (SD-07) | QR-01, R1, and semantic retrieval for preferences. No schema change needed. Krish |
| P1 plan: "LLM Recommendation", preferences only broke ties | Nemotron plans queries and filters by preferences, RAG over the catalog (SD-08) | The team's planned LLM step, made concrete. Krish |
| Old route: scrape live with no time limit | Time-budgeted pipeline, background completion, grace wait (SD-09) | QR-01. Krish |

## 4. Testing

See Testing.md for 4.1 (risks), 4.3 (inventory with oracle sources, T1 to T78), 4.4 (defects D1 to D15) and a draft of 4.6. Numbers for 4.4:

- Tests written / passing / failing: 78 / 78 / 0 (`cd backend && npm test`, about 3 s, no network)
- Flaky: T61 and T72 check timing with real timers (budgets of 600 ms and 2000 ms, with 150 to 300 ms of slack). They could fail on a heavily loaded machine.

For 4.5: line coverage 90.9%, branch coverage 90.5% (node's built-in coverage, 7 Dec 2026, see Testing.md for the reading of the pair). Tests with no assertion: 0. Tests that only assert nothing threw: 0 (T10 and T28 also assert the returned values).

### 4.2 Partitions and boundaries (recipe finder inputs)

| Input | Classes the spec distinguishes | Boundary values | Test ID, or NONE |
| --- | --- | --- | --- |
| Number of ingredients | 0 (error) / 1 to 10 (QR-01 range) / 11 to 20 (allowed) / over 20 (error) | 0, 1, 10, 20, 21 | 0: T68. 21: T68. 1: T59 to T67. 10: NONE (only in the QR-01 measurement). 20: NONE |
| Mode | flexible / strict / anything else (error) | n/a | T18, T65, T68 |
| Sort | best / popular / anything else (error) | n/a | best: T19. popular: T73. Bad: T68 |
| Preferences | none / one or more given | blank string ("  ") | T62, T63, T69 (blank) |
| Stored full matches | 0 / 1 to 2 (scrape live) / 3 or more (answer from catalog) | 2, 3 | 0: T60, T72. 3: T59. 2: T75 |
| Page response | 200 with recipe / 200 without / 4xx / network error / timeout / non-HTML | n/a | T28 to T30 |
| Recipe fields | all present / no name / no steps / no ingredients | n/a | T25 to T27, T30 |
| Ingredient line quantity | none / whole / fraction / unicode fraction / mixed / range | "1½", "2-3" | T2, T3, T6 |
| AI judge fit, with preferences | 0 to 4 (removed) / 5 to 10 (kept) | 4, 5 | 4: T56, T74. 5: T74 |
| Search time | within budget / past budget, waiting for a first match / hard limit | budget, hard limit | T61, T72 |

## 5.1 Traceability rows (recipe finder)

| ID | Requirement or decision | Design element | Code | Evidence | Status |
| --- | --- | --- | --- | --- | --- |
| FR-01 | Input ingredients | Web Client, Search API | `frontend/src/App.tsx`, `routes/webscrape.js` `parseSearch` | T68, T69 | OK |
| FR-02 | Multiple recipes for the ingredients | Recipe Finder, Match Scorer | `search/findRecipes.js`, `scraper/score.js` | T59, T60, T19; QR-01.md run | OK |
| FR-03 | Sort by popular | Match Scorer | `scraper/score.js` `popularity` | T73 | PARTIAL (only sites that publish ratings) |
| FR-04 | Measurements | Match Scorer (parser) | `scraper/normalize.js` `parseIngredientLine` | T1 to T6, T36 | PARTIAL (no unit conversion) |
| QR-01 | 3 s for 95% | Search pipeline, catalog | `search/findRecipes.js` | T61, T72, T76, T78; QR-01.md run 3 (100/100) | OK (measured with a seeded catalog) |
| QR-03 | 90% matching accuracy | Match Scorer | `scraper/normalize.js` `lineUses` | T11 (100 comparisons) | OK |
| CON-01 | Never generate recipes | AI agent | `ai/agent.js` `validateJudgements`, `ai/prompts.js` | T53 | OK |
| ADR-02 | Stored recipe catalog | Catalog | `catalog/catalog.js` | T38, T59 | DRIFTS (in-memory plus mirror, SD-07) |
| R1 | Survive a Supabase outage | Catalog mirror | `catalog/index.js` `createMirroredStore` | T43, T44 | OK |
| R6 | Blocked sites don't stop us | Recipe Finder | `scraper/extract.js`, `search.js` | T28, T32, T34 | PARTIAL (no robots.txt) |
| SD-08 | AI preference filtering | AI agent | `ai/agent.js` | T56, T57, T62 | OK |

## 6. Limitations and next steps (pick 3 to 5)

| Limitation | Risk it creates | First thing we would do next |
| --- | --- | --- |
| First-time searches with nothing in the catalog can take up to 5 s | QR-01 missed for new ingredient combinations | Schedule a nightly seed of popular combinations, and stream results to the page as they arrive |
| The AI's judgement isn't checked against labelled data | It could filter out good recipes for a preference, with nobody noticing | Hand-label 50 (recipe, preference) pairs and measure agreement, like the QR-03 set |
| Matching relies on hand-written lists (synonyms, compounds, staples) | Unlisted compounds are matched wrongly, lowering QR-03 on real data | Build a QR-03 set from real scraped lines, and let the AI propose list additions for review |
| Catalog lives in each server's memory and a local file | Catalog size grows memory, and servers don't share embeddings | Add a pgvector column in Supabase and query it there |
| robots.txt and site terms aren't checked | Legal and ethical risk, and sites may block us (R6) | Check robots.txt before each fetch and cache the answer per site |

## 7. Demo plan (recipe finder part)

- **Before the demo:** `npm run seed` on the demo laptop, then `npm start`, and sign in with a test Google account (no personal data on screen).
- **Scenario 1, catalog answer and AI filtering:** search "chicken, rice", flavor "spicy", food type "soup". It comes back in about 1.5 s. Show the "Preference fit" badges and "Why" reasons, and open "filtered out" to show fried rice removed for not being a soup.
- **Scenario 2, strict mode and measurements:** "pasta, tomatoes, garlic" in Strict mode. Open "Recipe details" to show the extracted measurements next to the raw lines, and point out salt, olive oil and pasta water allowed as staples.
- **Scenario 3, live search:** an unusual combination (for example "quinoa, kale, feta"). The server console shows the AI's search queries, skipped pages with reasons, and the timing. Point out it's slower the first time, and fast when repeated (QR-01 story).
- **Fallback if the live run fails:** if NVIDIA or Tavily is down, the app still answers from the catalog without AI ranking (show `AI_DISABLED=true`). If the network is down, show `npm test` (78 passing) and a recording of scenario 1.
- **Questions to be ready for:** why matchScore and not the AI decides the order (QR-03 needs a deterministic, testable match), how the AI is stopped from inventing recipes (T53), and why a pipeline instead of an autonomous agent (SD-10).

## 9. AI-use log entry (for the member who submitted this work to fill in and sign)

| Member | Tool and version | What it was used for | How the output was verified |
| --- | --- | --- | --- |
| (scraper owner) | Claude Code (Claude Opus 5.5), Dec 2026 | Drafted the ingredient parser, scraper hardening, catalog, Nemotron agent, tests and these docs | Reviewed each commit, ran `npm test` (78 passing) and real searches. The QR-03 labels and all oracle sources were checked by hand against P1/P2. **Fill in what you personally reviewed or changed.** |

NVIDIA Nemotron is part of the product, not a tool used to write it. It belongs in the design sections (SD-08), not this log.
