import assert from "node:assert/strict";
import { test } from "node:test";
import { formatIngredient, searchIngredientNames } from "../src/measurements.ts";

// Expected factors are based on the NIST SP 811 mass and volume tables.
const conversions = [
  ["1 lb potatoes", "metric", "453.6 g potatoes"],
  ["4 ounces chocolate", "metric", "113.4 g chocolate"],
  ["3 lbs potatoes", "metric", "1.361 kg potatoes"],
  ["1 tsp. vanilla", "metric", "4.929 mL vanilla"],
  ["2 tbsp olive oil", "metric", "29.57 mL olive oil"],
  ["1 fl. oz milk", "metric", "29.57 mL milk"],
  ["1 fluid ounce milk", "metric", "29.57 mL milk"],
  ["1 oz milk", "metric", "28.35 g milk"],
  ["1 cup water", "metric", "236.6 mL water"],
  ["1 pint broth", "metric", "473.2 mL broth"],
  ["1 quart broth", "metric", "946.4 mL broth"],
  ["1 US gallon broth", "metric", "3.785 L broth"],
  ["1 U.S. cup water", "metric", "236.6 mL water"],
  ["1 gal broth", "metric", "3.785 L broth"],
  ["1 kilogram chicken", "us", "2.205 lb chicken"],
  ["500g chicken", "us", "1.102 lb chicken"],
  ["125 grams flour", "us", "4.409 oz flour"],
  ["10 mg saffron", "us", "0.0003527 oz saffron"],
  ["5 mL lemon juice", "us", "1.014 tsp lemon juice"],
  ["30 millilitres oil", "us", "2.029 tbsp oil"],
  ["240 mL cream", "us", "1.014 cups cream"],
  ["1 litre broth", "us", "1.057 qt broth"],
  ["4L water", "us", "1.057 gal water"],
  ["236.5882365 mL cream", "us", "1 cup cream"],
  ["236.5882365–300 mL cream", "us", "1–1.268 cups cream"],
];

for (const [input, system, expected] of conversions) {
  test(`${system}: ${input} → ${expected}`, () => {
    assert.equal(formatIngredient(input, system), expected);
  });
}

test("converts fractions, mixed numbers, decimals and ranges before rounding", () => {
  const cases = [
    ["1/3 cup rice", "78.86 mL rice"],
    ["1⁄3 cup rice", "78.86 mL rice"],
    ["½ cup rice", "118.3 mL rice"],
    [".5 cup rice", "118.3 mL rice"],
    ["1 1/2 cups rice", "354.9 mL rice"],
    ["1½ cups rice", "354.9 mL rice"],
    ["1\u00a0½ cups rice", "354.9 mL rice"],
    ["1–2 cups rice", "236.6–473.2 mL rice"],
    ["1 to 2 Cups rice", "236.6–473.2 mL rice"],
    ["1/2-3/4 tsp salt", "2.464–3.697 mL salt"],
    ["about 1 tbsp of oil, divided", "about 14.79 mL of oil, divided"],
    ["~2 cups finely chopped onion (packed)", "~473.2 mL finely chopped onion (packed)"],
    ["1,000 lb potatoes", "453.6 kg potatoes"],
  ];
  for (const [input, expected] of cases) assert.equal(formatIngredient(input, "metric"), expected);
});

test("preserves source wording for Original and already matching units", () => {
  assert.equal(formatIngredient("1 ½ cups white rice, divided", "original"), "1 ½ cups white rice, divided");
  assert.equal(formatIngredient("500g Tomatoes", "metric"), "500g Tomatoes");
  assert.equal(formatIngredient("1/4 tsp salt", "us"), "1/4 tsp salt");
});

test("keeps ambiguous, malformed, and non-measurement lines as written", () => {
  const lines = [
    "", "For the sauce:", "Salt to taste", "2 cloves garlic", "1 (14 oz) can tomatoes",
    "1 14-ounce can tomatoes", "1 cup (250 mL) water", "1 cup (metric) water",
    "1 cup Imperial water", "1 Australian tablespoon oil", "1 dry pint blueberries",
    "1 cup plus ½ tsp salt", "1 lb 4 oz butter", "1 cup / 250 mL water", "1 cup or ½ pint water",
    "1 cup minus 1 tablespoon oil", "1 cup and a half of flour", "1 cup (½ pint) water",
    "1/0 cup water", "1 4/3 cups water", "-1 cup water", "2–1 cups water",
    "2 cupfuls flour", "2 cupsized items", "2 oz-sized portions", "2 US g salt",
  ];
  for (const line of lines) {
    assert.equal(formatIngredient(line, "metric"), line, line);
    assert.equal(formatIngredient(line, "us"), line, line);
  }
});

test("search strips recognized measurements and keeps the ingredient names", () => {
  assert.deepEqual(searchIngredientNames("500g chicken, 1½ cups rice, 2 tbsp of oil, tomatoes"), [
    "chicken", "rice", "oil", "tomatoes",
  ]);
  assert.deepEqual(searchIngredientNames("1,000 g flour, ½–¾ cup milk,, 5-spice powder, canola oil"), [
    "flour", "milk", "5-spice powder", "canola oil",
  ]);
  assert.deepEqual(searchIngredientNames("1 cup, 2 liters of, , "), []);
});
