// Ingredient parsing and matching. Oracles come from FR-04 (measurements), QR-03 / QAS-03 (match accuracy),
// assumption A1 (synonyms) and the strict-mode definition in P1 1.3. See docs/Scraper Docs/Testing.md.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lineCovered, lineUses, parseIngredientLine } from "../scraper/normalize.js";

const pick = ({ quantity, quantityMax, unit, name }) => ({ quantity, quantityMax, unit, name });

test("T1 FR-04: quantity, unit and name are split out of a plain line", () => {
  assert.deepEqual(pick(parseIngredientLine("2 cups all-purpose flour")), {
    quantity: 2, quantityMax: null, unit: "cup", name: "all purpose flour",
  });
});

test("T2 FR-04: unicode and mixed fractions become numbers", () => {
  assert.equal(parseIngredientLine("1 ½ cups milk").quantity, 1.5);
  assert.equal(parseIngredientLine("1½ cups milk").quantity, 1.5);
  assert.equal(parseIngredientLine("¾ tsp salt").quantity, 0.75);
  assert.equal(parseIngredientLine("1/3 cup sugar").quantity, 0.333);
});

test("T3 FR-04: a range keeps both ends", () => {
  const line = parseIngredientLine("2-3 tbsp olive oil");
  assert.equal(line.quantity, 2);
  assert.equal(line.quantityMax, 3);
  assert.equal(line.unit, "tablespoon");
});

test("T4 FR-04: unit abbreviations with dots and the 'of' after a unit", () => {
  assert.deepEqual(pick(parseIngredientLine("1 lb. ground beef")), {
    quantity: 1, quantityMax: null, unit: "pound", name: "ground beef",
  });
  assert.deepEqual(pick(parseIngredientLine("a pinch of salt")), {
    quantity: 1, quantityMax: null, unit: "pinch", name: "salt",
  });
});

test("T5 FR-04: a package size in brackets goes to the note, not the quantity", () => {
  const line = parseIngredientLine("1 (14 oz) can diced tomatoes, drained");
  assert.equal(line.quantity, 1);
  assert.equal(line.unit, "can");
  assert.equal(line.name, "tomato");
  assert.match(line.note, /14 oz/);
  assert.match(line.note, /drained/);
});

test("T6 FR-04: a line with no quantity keeps a null quantity instead of guessing", () => {
  const line = parseIngredientLine("Salt and pepper to taste");
  assert.equal(line.quantity, null);
  assert.equal(line.unit, null);
  assert.equal(line.name, "salt and pepper");
});

test("T7 raw data is kept unchanged next to the parsed fields", () => {
  const raw = "  1 ½ cups finely chopped scallions, divided ";
  assert.equal(parseIngredientLine(raw).raw, raw);
});

test("T8 a section heading is flagged and has no name", () => {
  const line = parseIngredientLine("For the sauce:");
  assert.equal(line.heading, true);
  assert.equal(line.name, "");
});

test("T9 'optional' and 'for garnish' lines are flagged optional", () => {
  assert.equal(parseIngredientLine("1/2 cup Parmesan cheese (optional)").optional, true);
  assert.equal(parseIngredientLine("Fresh parsley, for garnish").optional, true);
  assert.equal(parseIngredientLine("2 cups rice").optional, false);
});

test("T10 empty and missing lines do not throw", () => {
  assert.equal(parseIngredientLine("").name, "");
  assert.equal(parseIngredientLine(undefined).name, "");
  assert.equal(lineUses(parseIngredientLine(""), "egg"), false);
});

test("T11 QR-03: at least 90% of the 100 hand-labelled comparisons are classified correctly", (t) => {
  const { comparisons } = JSON.parse(readFileSync(new URL("./fixtures/qr03-comparisons.json", import.meta.url)));
  assert.equal(comparisons.length, 100);

  const wrong = comparisons.filter(({ user, line, match }) => lineUses(parseIngredientLine(line), user) !== match);
  const accuracy = (comparisons.length - wrong.length) / comparisons.length;
  t.diagnostic(`QR-03 accuracy ${(accuracy * 100).toFixed(0)}% (${wrong.length} wrong)`);
  for (const item of wrong) t.diagnostic(`wrong: "${item.user}" vs "${item.line}", expected ${item.match}`);
  assert.ok(accuracy >= 0.9, `accuracy ${accuracy} is below the QR-03 threshold of 0.9`);
});

// Strict mode (P1 1.3): only the user's ingredients plus pantry staples (water, oil, salt, pepper).
test("T12 strict: pantry staples are allowed without being listed", () => {
  for (const line of ["1 tsp kosher salt", "2 tbsp extra virgin olive oil", "1 cup water", "Salt and pepper to taste"]) {
    assert.equal(lineCovered(parseIngredientLine(line), ["egg"]), true, line);
  }
});

test("T13 strict: words that contain a staple are not staples (unsalted butter, foil, bell pepper)", () => {
  for (const line of ["1/2 cup unsalted butter", "aluminum foil", "1 red bell pepper", "2 tbsp sesame oil"]) {
    assert.equal(lineCovered(parseIngredientLine(line), ["egg"]), false, line);
  }
});

test("T14 strict: a part or variety of a listed ingredient is covered, a product made from it is not", () => {
  assert.equal(lineCovered(parseIngredientLine("2 chicken thighs"), ["chicken"]), true);
  assert.equal(lineCovered(parseIngredientLine("1 lb chicken"), ["chicken breast"]), true);
  assert.equal(lineCovered(parseIngredientLine("2 cups chicken broth"), ["chicken"]), false);
});

test("T15 strict: optional lines and headings never block a recipe", () => {
  assert.equal(lineCovered(parseIngredientLine("Fresh parsley, for garnish"), ["egg"]), true);
  assert.equal(lineCovered(parseIngredientLine("For the topping:"), ["egg"]), true);
});

test("T36 D5: nested brackets become one clean note", () => {
  const line = parseIngredientLine("6 large eggs ((keep one aside for brushing))");
  assert.equal(line.name, "egg");
  assert.equal(line.note, "keep one aside for brushing");
  const size = parseIngredientLine("1 tube crescent rolls ((8 ounces))");
  assert.equal(size.unit, "tube");
  assert.equal(size.name, "crescent roll");
  assert.equal(size.note, "8 ounces");
});

test("T37 D7: 'such as' and 'like' examples don't hide the ingredient", () => {
  assert.equal(lineUses(parseIngredientLine("1 cup cheese like colby or sharp cheddar"), "cheese"), true);
  assert.equal(parseIngredientLine("2 cups greens, such as kale").name, "green");
  assert.equal(parseIngredientLine("1 cup hard cheese such as parmesan").name, "hard cheese");
});

test("T71 D9-D11: a kind of an ingredient is covered by the general name, '&' and pasta water are staples", () => {
  assert.equal(lineCovered(parseIngredientLine("12 oz spaghetti"), ["pasta"]), true);
  assert.equal(lineUses(parseIngredientLine("1 lb penne"), "pasta"), true);
  assert.equal(lineUses(parseIngredientLine("1 cup shredded mozzarella"), "cheese"), true);
  assert.equal(lineCovered(parseIngredientLine("Salt & pepper"), ["egg"]), true);
  assert.equal(lineCovered(parseIngredientLine("1/2 cup reserved pasta water"), ["egg"]), true);
  assert.equal(lineUses(parseIngredientLine("1 lb spaghetti"), "spaghetti"), true);
  assert.equal(lineUses(parseIngredientLine("1 lb pasta"), "spaghetti"), false, "general doesn't cover specific");
});
