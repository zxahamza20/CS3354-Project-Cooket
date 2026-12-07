// Turns a raw ingredient line like "1 ½ cups finely chopped scallions, divided" into
// { raw, quantity: 1.5, quantityMax: null, unit: "cup", name: "green onion", note: "divided", optional: false }.
// The raw line is always kept: this only adds a cleaned view next to the scraped data, it never replaces it.

const UNICODE_FRACTIONS = {
  "¼": "1/4", "½": "1/2", "¾": "3/4", "⅐": "1/7", "⅑": "1/9", "⅒": "1/10", "⅓": "1/3", "⅔": "2/3",
  "⅕": "1/5", "⅖": "2/5", "⅗": "3/5", "⅘": "4/5", "⅙": "1/6", "⅚": "5/6", "⅛": "1/8", "⅜": "3/8",
  "⅝": "5/8", "⅞": "7/8",
};

// Canonical unit -> spellings found on recipe sites. Matched case-insensitively after dropping a trailing dot.
const UNITS = {
  teaspoon: ["teaspoon", "teaspoons", "tsp", "tsps", "t"],
  tablespoon: ["tablespoon", "tablespoons", "tbsp", "tbsps", "tbs", "tbl", "tblsp"],
  cup: ["cup", "cups", "c"],
  "fluid ounce": ["fluid ounce", "fluid ounces", "fl oz", "fl. oz"],
  ounce: ["ounce", "ounces", "oz"],
  pound: ["pound", "pounds", "lb", "lbs"],
  gram: ["gram", "grams", "g", "gr"],
  kilogram: ["kilogram", "kilograms", "kg", "kgs"],
  milligram: ["milligram", "milligrams", "mg"],
  milliliter: ["milliliter", "milliliters", "millilitre", "millilitres", "ml"],
  liter: ["liter", "liters", "litre", "litres", "l"],
  pint: ["pint", "pints", "pt"],
  quart: ["quart", "quarts", "qt"],
  gallon: ["gallon", "gallons", "gal"],
  pinch: ["pinch", "pinches"],
  dash: ["dash", "dashes"],
  clove: ["clove", "cloves"],
  can: ["can", "cans", "tin", "tins"],
  jar: ["jar", "jars"],
  package: ["package", "packages", "pkg", "pkgs", "packet", "packets", "pack", "packs", "envelope", "envelopes"],
  stick: ["stick", "sticks"],
  slice: ["slice", "slices"],
  piece: ["piece", "pieces"],
  bunch: ["bunch", "bunches"],
  sprig: ["sprig", "sprigs"],
  head: ["head", "heads"],
  stalk: ["stalk", "stalks"],
  handful: ["handful", "handfuls"],
  bag: ["bag", "bags"],
  tube: ["tube", "tubes"],
  box: ["box", "boxes"],
  bottle: ["bottle", "bottles"],
  container: ["container", "containers"],
  sheet: ["sheet", "sheets"],
  drop: ["drop", "drops"],
  inch: ["inch", "inches", "in"],
};

const UNIT_LOOKUP = new Map(
  Object.entries(UNITS).flatMap(([canonical, spellings]) => spellings.map((spelling) => [spelling, canonical])),
);
// Longest first so "fl oz" wins over "fl" and "fluid ounces" over "fluid".
const UNIT_SPELLINGS = [...UNIT_LOOKUP.keys()].sort((a, b) => b.length - a.length);

// Words that describe preparation or size, not what the ingredient is. Dropped from the name.
const DESCRIPTORS = new Set([
  "chopped", "diced", "minced", "sliced", "grated", "shredded", "crushed", "cubed", "halved", "quartered",
  "peeled", "seeded", "deveined", "trimmed", "rinsed", "drained", "softened", "melted", "beaten", "sifted",
  "packed", "divided", "julienned", "torn", "mashed", "zested", "juiced", "cored", "pitted", "thawed",
  "finely", "roughly", "coarsely", "thinly", "thickly", "freshly", "lightly", "firmly", "loosely", "well",
  "fresh", "large", "small", "medium", "extra", "big", "heaping", "level", "scant", "about", "approximately",
  "boneless", "skinless", "raw", "whole", "optional", "room", "temperature", "lukewarm", "uncooked", "cooked",
  "of", "a", "an", "the", "plus", "more", "for", "to", "taste", "serving", "garnish", "needed", "desired",
  "reserved", "dried", "dry",
]);

// Different names for the same ingredient (assumption A1). Keys and values are singular, lowercase phrases.
const SYNONYMS = new Map([
  ["scallion", "green onion"],
  ["spring onion", "green onion"],
  ["garbanzo bean", "chickpea"],
  ["garbanzo", "chickpea"],
  ["courgette", "zucchini"],
  ["aubergine", "eggplant"],
  ["coriander leaf", "cilantro"],
  ["capsicum", "bell pepper"],
  ["prawn", "shrimp"],
  ["beef mince", "ground beef"],
  ["hamburger", "ground beef"],
  ["confectioners sugar", "powdered sugar"],
  ["icing sugar", "powdered sugar"],
  ["caster sugar", "superfine sugar"],
  ["plain flour", "all purpose flour"],
  ["all-purpose flour", "all purpose flour"],
  ["ap flour", "all purpose flour"],
  ["bicarbonate of soda", "baking soda"],
  ["bicarb", "baking soda"],
  ["rocket", "arugula"],
  ["mangetout", "snow pea"],
  ["corn flour", "cornstarch"],
  ["cornflour", "cornstarch"],
  ["double cream", "heavy cream"],
  ["heavy whipping cream", "heavy cream"],
  ["single cream", "light cream"],
  ["chicken stock", "chicken broth"],
  ["beef stock", "beef broth"],
  ["vegetable stock", "vegetable broth"],
  ["chilli", "chili"],
  ["chile", "chili"],
  ["yoghurt", "yogurt"],
]);

// Plurals the suffix rules can't work out.
const IRREGULAR = new Map([
  ["leaves", "leaf"], ["loaves", "loaf"], ["halves", "half"], ["knives", "knife"], ["teeth", "tooth"],
  ["geese", "goose"], ["mice", "mouse"], ["potatoes", "potato"], ["tomatoes", "tomato"],
]);
// Words that end in s but aren't plural. Words ending in "ss" or "us" are handled by the rule itself.
const NOT_PLURAL = new Set(["molasses", "grits", "brussels", "swiss", "series", "species", "gas", "plus", "is", "jus"]);

const STAPLES = new Set([
  "water", "ice", "ice water", "boiling water", "salt", "kosher salt", "sea salt", "table salt", "fine salt",
  "flaky salt", "pepper", "black pepper", "ground black pepper", "ground pepper", "white pepper",
  "peppercorn", "black peppercorn", "salt and pepper", "salt and black pepper", "oil", "olive oil",
  "extra virgin olive oil", "virgin olive oil", "vegetable oil", "canola oil", "cooking oil", "neutral oil",
  "sunflower oil", "cooking spray", "nonstick cooking spray", "oil spray", "pasta water", "cooking water",
  "hot water", "cold water", "warm water", "salt pepper",
]);

// Lowercase, strip accents, and keep letters, digits and spaces only.
export function simplify(text) {
  return String(text ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’']/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function singular(word) {
  if (IRREGULAR.has(word)) return IRREGULAR.get(word);
  if (NOT_PLURAL.has(word) || word.length <= 3 || !word.endsWith("s") || /(ss|us)$/.test(word)) return word;
  if (word.endsWith("ies")) return word.slice(0, -3) + "y"; // berries -> berry
  if (/(ches|shes|xes|oes)$/.test(word)) return word.slice(0, -2); // peaches -> peach, tomatoes -> tomato
  return word.slice(0, -1); // eggs -> egg
}

function baseName(text) {
  const words = simplify(text)
    .split(" ")
    .filter((word) => word && !/^\d/.test(word))
    .map(singular);
  const kept = words.filter((word) => !DESCRIPTORS.has(word));
  return (kept.length ? kept : words).join(" ");
}

// Synonym keys go through the same cleanup as the text they are compared with, so "confectioners' sugar"
// and "bicarbonate of soda" are found after plurals and filler words are gone. Longest first.
let synonymList;
function applySynonyms(phrase) {
  synonymList ??= [...SYNONYMS]
    .map(([from, to]) => [baseName(from), baseName(to)])
    // A key that cleans down to part of its own target ("minced beef" -> "beef") would rewrite every "beef".
    .filter(([from, to]) => from && !` ${to} `.includes(` ${from} `))
    .sort((a, b) => b[0].length - a[0].length);
  let result = ` ${phrase} `;
  for (const [from, to] of synonymList) {
    result = result.replaceAll(` ${from} `, ` ${to} `);
  }
  return result.trim();
}

// The comparable form of an ingredient name: simplified, singular, descriptors dropped, synonyms applied.
// Used on both what the user typed and what the recipe lists, so both sides are compared the same way.
export function canonicalName(text) {
  return applySynonyms(baseName(text));
}

function parseNumber(text) {
  const parts = text.trim().split(/\s+/);
  let total = 0;
  for (const part of parts) {
    if (part.includes("/")) {
      const [numerator, denominator] = part.split("/").map(Number);
      if (!denominator) return null;
      total += numerator / denominator;
    } else {
      total += Number(part);
    }
  }
  return Number.isFinite(total) ? Math.round(total * 1000) / 1000 : null;
}

const NUMBER = String.raw`(?:\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?)`;
const QUANTITY_PATTERN = new RegExp(String.raw`^(${NUMBER})(?:\s*(?:-|–|—|to|or)\s*(${NUMBER}))?\s*`);

function takeUnit(text) {
  const lower = text.toLowerCase();
  for (const spelling of UNIT_SPELLINGS) {
    if (!lower.startsWith(spelling)) continue;
    const rest = text.slice(spelling.length);
    // The unit must end at a word boundary: "c" must not match "carrots", "t" must not match "tomato".
    if (rest && !/^[.\s,)]/.test(rest)) continue;
    // Units are only looked for after a quantity, so single letters like "c" and "l" are safe here.
    return { unit: UNIT_LOOKUP.get(spelling), rest: rest.replace(/^\.?\s*/, "").replace(/^of\s+/i, "") };
  }
  return { unit: null, rest: text };
}

function cleanLine(raw) {
  let text = String(raw ?? "")
    .replace(/[▢☐□•·*]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  // "1½" -> "1 1/2", "½" -> "1/2"
  text = text.replace(/(\d)?([¼½¾⅐⅑⅒⅓⅔⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])/g, (_, whole, fraction) =>
    `${whole ? `${whole} ` : ""}${UNICODE_FRACTIONS[fraction]}`,
  );
  return text.replace(/(\d)⁄(\d)/g, "$1/$2"); // fraction slash
}

const OPTIONAL_PATTERN = /\b(optional|for garnish|to garnish|garnish|for serving|to serve|if desired|as needed)\b/i;

// Splits one scraped ingredient line into quantity, unit, name and note.
export function parseIngredientLine(raw) {
  const text = cleanLine(raw);
  const result = {
    raw: String(raw ?? ""),
    quantity: null,
    quantityMax: null,
    unit: null,
    name: "",
    note: "",
    optional: OPTIONAL_PATTERN.test(text),
  };

  // A section heading like "For the sauce:" is not an ingredient.
  if (/:\s*$/.test(text)) {
    result.heading = true;
    result.name = "";
    return result;
  }

  let rest = text;
  const notes = [];

  const quantityMatch = rest.match(QUANTITY_PATTERN);
  if (quantityMatch) {
    result.quantity = parseNumber(quantityMatch[1]);
    result.quantityMax = quantityMatch[2] ? parseNumber(quantityMatch[2]) : null;
    rest = rest.slice(quantityMatch[0].length);
  } else if (/^(a|an|one)\s+/i.test(rest)) {
    // "a pinch of salt", "an onion"
    result.quantity = 1;
    rest = rest.replace(/^(a|an|one)\s+/i, "");
  }

  // A size in brackets right after the number, "1 (14 ounce) can tomatoes".
  rest = rest.replace(/^\(+([^()]*)\)+\s*/, (_, size) => {
    notes.push(size.trim());
    return "";
  });

  if (result.quantity !== null || /^(pinch|dash|handful)\b/i.test(rest)) {
    const { unit, rest: afterUnit } = takeUnit(rest);
    if (unit) {
      result.unit = unit;
      rest = afterUnit;
    }
  }

  // Everything in brackets and after the first comma is a note, not part of the name.
  // Innermost brackets first, so "((8 ounces))" is handled; any unmatched bracket is dropped.
  let previous;
  do {
    previous = rest;
    rest = rest.replace(/\(([^()]*)\)/g, (_, inner) => {
      if (inner.trim()) notes.push(inner.trim());
      return " ";
    });
  } while (rest !== previous);
  rest = rest.replace(/[()]/g, " ");
  // "cheese such as colby" or "cheese like cheddar": the examples are a note.
  rest = rest.replace(/\s(such as|like|e\.g\.|i\.e\.)\s.*$/i, (match) => {
    notes.push(match.trim());
    return "";
  });
  const commaIndex = rest.indexOf(",");
  if (commaIndex !== -1) {
    notes.push(rest.slice(commaIndex + 1).trim());
    rest = rest.slice(0, commaIndex);
  }
  // "salt, to taste" is handled by the comma; "salt to taste" is not.
  rest = rest.replace(/\b(to taste|as needed|for garnish|for serving|optional)\b.*$/i, (match) => {
    notes.push(match.trim());
    return "";
  });

  result.name = canonicalName(rest);
  result.note = notes.filter(Boolean).join("; ");
  return result;
}

// Names that are a kind of a more general ingredient: someone with "pasta" has what "spaghetti" needs.
const KIND_OF = new Map([
  ...["spaghetti", "penne", "linguine", "fettuccine", "rigatoni", "macaroni", "fusilli", "farfalle", "orzo",
    "lasagna", "rotini", "ziti", "tagliatelle", "pappardelle", "vermicelli", "spaghettini", "bucatini", "gnocchi",
    "elbow macaroni", "angel hair"].map((kind) => [kind, "pasta"]),
  ...["mozzarella", "parmesan", "cheddar", "feta", "ricotta", "gouda", "brie", "provolone", "gruyere", "pecorino",
    "halloumi", "paneer", "monterey jack", "colby", "swiss", "goat cheese", "blue cheese"].map((kind) => [kind, "cheese"]),
]);

function generalName(name) {
  for (const [kind, general] of KIND_OF) {
    if (name === kind || name.endsWith(` ${kind}`)) return general;
  }
  return null;
}

// The parts a line accepts: "butter or margarine" -> ["butter or margarine", "butter", "margarine"].
// "and" splits too, so "salt and pepper" is two staples; the whole name is kept for "half and half".
export function nameAlternatives(name) {
  const parts = name
    .split(/\s+(?:or|and)\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
  const general = [name, ...parts].map(generalName).filter(Boolean);
  return [...new Set([name, ...parts, ...general])].filter(Boolean);
}

// Words that name a part of an ingredient. "chicken" is used by "chicken thighs" and "garlic" by
// "garlic cloves", but "egg" is not used by "egg noodles" and "garlic" not by "garlic powder".
const PART_WORDS = new Set([
  "thigh", "breast", "wing", "leg", "drumstick", "fillet", "filet", "tender", "tenderloin", "cutlet", "loin",
  "chop", "rib", "shoulder", "steak", "white", "yolk", "clove", "leaf", "sprig", "stalk", "floret", "head",
  "bulb", "root", "juice", "zest", "wedge", "slice", "piece", "chunk", "strip", "half", "quarter", "cube",
  "kernel", "spear", "heart", "link", "round", "mince",
  // A category word after a variety: "cheddar" names "cheddar cheese".
  "cheese",
]);

// Names where a shorter ending is a different ingredient: "butter" is not "peanut butter".
const COMPOUNDS = [
  "peanut butter", "almond butter", "apple butter", "cocoa butter", "cashew butter", "bell pepper",
  "chili pepper", "jalapeno pepper", "sour cream", "ice cream", "coconut cream", "coconut milk", "almond milk",
  "oat milk", "soy milk", "rice milk", "condensed milk", "evaporated milk", "sweet potato", "green onion",
  "cream cheese", "cottage cheese", "coconut water", "coconut oil", "sesame oil", "corn starch", "potato starch",
  "baking powder", "baking soda", "rice cake", "ginger ale", "root beer",
].map((compound) => compound.split(" "));

// True when phrase names the ingredient that container names: same words in order, followed only by a part word
// (or nothing), and not just the end of a compound like "peanut butter".
export function namesSameIngredient(container, phrase) {
  const words = container.split(" ").filter(Boolean);
  const wanted = phrase.split(" ").filter(Boolean);
  if (wanted.length === 0) return false;

  for (let start = 0; start + wanted.length <= words.length; start++) {
    if (!wanted.every((word, i) => words[start + i] === word)) continue;
    const end = start + wanted.length;
    if (end < words.length && !PART_WORDS.has(words[end])) continue;
    // Reject when the match sits inside a longer compound: "butter" in "peanut butter", "cream" in "cream cheese".
    const splitsCompound = COMPOUNDS.some((compound) => {
      if (compound.length <= wanted.length) return false;
      for (let at = Math.max(0, end - compound.length); at <= start; at++) {
        if (compound.every((word, i) => words[at + i] === word)) return true;
      }
      return false;
    });
    if (!splitsCompound) return true;
  }
  return false;
}

// Does this recipe line use what the user typed? "egg" matches "2 large eggs" but not "1 eggplant".
export function lineUses(parsedLine, userIngredient) {
  const wanted = canonicalName(userIngredient);
  if (!wanted || parsedLine.heading || !parsedLine.name) return false;
  return nameAlternatives(parsedLine.name).some((name) => namesSameIngredient(name, wanted));
}

export function isStaple(parsedLine) {
  if (STAPLES.has(parsedLine.name)) return true;
  const [, ...parts] = nameAlternatives(parsedLine.name);
  return parts.length > 0 && parts.every((name) => STAPLES.has(name));
}

// Strict mode: is this recipe line something the user has, a pantry staple, optional, or a heading?
// Covered when the user's ingredient names it ("chicken" covers "chicken thighs"), or it is a more general
// name for what the user has ("chicken" is covered by "chicken breast", but not by "chicken broth").
export function lineCovered(parsedLine, userIngredients) {
  if (parsedLine.heading || parsedLine.optional || !parsedLine.name) return true;
  if (isStaple(parsedLine)) return true;
  const alternatives = nameAlternatives(parsedLine.name);
  return userIngredients.some((ingredient) => {
    const wanted = canonicalName(ingredient);
    return alternatives.some((name) => namesSameIngredient(name, wanted) || namesSameIngredient(wanted, name));
  });
}

export const PANTRY_STAPLES = [...STAPLES];
