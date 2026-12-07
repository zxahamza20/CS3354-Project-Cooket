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

The QR-03 labels in `backend/test/fixtures/qr03-comparisons.json` were written by hand from the definition at the top of that file before the matcher was run against them. They are an oracle from the requirement, not from the code.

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

## What this suite can't catch (P3 4.6, draft)

The QR-03 set is 100 lines we picked ourselves. After fixing D1 to D4 it scores 100%, so it now partly reflects the matcher it was used to tune. A fresh set from real scraped pages would give an honest accuracy figure. Compounds that aren't on the hand-written list ("shea butter", "rice paper") would be matched wrongly and no test would notice.
