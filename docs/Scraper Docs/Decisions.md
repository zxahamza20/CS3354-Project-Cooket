# Scraper design decisions and deviations from P1/P2

Each entry says what P1/P2 planned, what the code does now, and why. Use these for P3 section 3.3 (Deviations from the approved design), section 2.2 (dropped or deferred) and section 6 (limitations). IDs are stable, so the P3 document can cite them (for example "see SD-04").

| ID | Area | Deviates from P1/P2? |
| --- | --- | --- |
| SD-01 | Ingredient normalization on read, raw data kept | Yes, P2 Q1 / R2 |
| SD-02 | Head-noun matching rule for QR-03 | Refines P1 Q3 |
| SD-03 | Strict mode staples are a fixed list of whole names | Refines P1 1.3 |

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
