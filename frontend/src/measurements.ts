export type MeasurementSystem = "original" | "metric" | "us";
type Dimension = "mass" | "volume";

interface Unit {
  system: Exclude<MeasurementSystem, "original">;
  dimension: Dimension;
  symbol: string;
  factor: number;
}

// Mass factors are in grams, volume factors are in milliliters.
// https://www.nist.gov/pml/special-publication-811/nist-guide-si-appendix-b-conversion-factors/nist-guide-si-appendix-b9
const pound = 453.59237;
const gallon = 3785.411784;
const units = {
  mg: { system: "metric", dimension: "mass", symbol: "mg", factor: 0.001 },
  g: { system: "metric", dimension: "mass", symbol: "g", factor: 1 },
  kg: { system: "metric", dimension: "mass", symbol: "kg", factor: 1000 },
  ml: { system: "metric", dimension: "volume", symbol: "mL", factor: 1 },
  l: { system: "metric", dimension: "volume", symbol: "L", factor: 1000 },
  oz: { system: "us", dimension: "mass", symbol: "oz", factor: pound / 16 },
  lb: { system: "us", dimension: "mass", symbol: "lb", factor: pound },
  tsp: { system: "us", dimension: "volume", symbol: "tsp", factor: gallon / 768 },
  tbsp: { system: "us", dimension: "volume", symbol: "tbsp", factor: gallon / 256 },
  floz: { system: "us", dimension: "volume", symbol: "fl oz", factor: gallon / 128 },
  cup: { system: "us", dimension: "volume", symbol: "cup", factor: gallon / 16 },
  pt: { system: "us", dimension: "volume", symbol: "pt", factor: gallon / 8 },
  qt: { system: "us", dimension: "volume", symbol: "qt", factor: gallon / 4 },
  gal: { system: "us", dimension: "volume", symbol: "gal", factor: gallon },
} as const satisfies Record<string, Unit>;

const aliases = {
  mg: ["mg", "milligram", "milligrams"],
  g: ["g", "gram", "grams"],
  kg: ["kg", "kgs", "kilogram", "kilograms"],
  ml: ["ml", "milliliter", "milliliters", "millilitre", "millilitres"],
  l: ["l", "liter", "liters", "litre", "litres"],
  oz: ["oz", "ounce", "ounces"],
  lb: ["lb", "lbs", "pound", "pounds"],
  tsp: ["tsp", "tsps", "teaspoon", "teaspoons"],
  tbsp: ["tbsp", "tbsps", "tblsp", "tablespoon", "tablespoons"],
  floz: ["fl oz", "fl. oz", "fluid ounce", "fluid ounces"],
  cup: ["cup", "cups"],
  pt: ["pt", "pts", "pint", "pints"],
  qt: ["qt", "qts", "quart", "quarts"],
  gal: ["gal", "gals", "gallon", "gallons"],
} satisfies Record<keyof typeof units, string[]>;

const unitsByName = new Map(
  (Object.keys(aliases) as (keyof typeof units)[]).flatMap((unit) =>
    aliases[unit].map((alias) => [alias, units[unit]] as const),
  ),
);
const unitPattern = [...unitsByName.keys()]
  .sort((a, b) => b.length - a.length)
  .map((alias) => alias.replaceAll(".", String.raw`\.`).replaceAll(" ", String.raw`\s+`))
  .join("|");

const fractions: Record<string, number> = {
  "¼": 1 / 4, "½": 1 / 2, "¾": 3 / 4, "⅐": 1 / 7, "⅑": 1 / 9, "⅒": 1 / 10,
  "⅓": 1 / 3, "⅔": 2 / 3, "⅕": 1 / 5, "⅖": 2 / 5, "⅗": 3 / 5, "⅘": 4 / 5,
  "⅙": 1 / 6, "⅚": 5 / 6, "⅛": 1 / 8, "⅜": 3 / 8, "⅝": 5 / 8, "⅞": 7 / 8,
};
const unicodeFraction = `[${Object.keys(fractions).join("")}]`;
const numericFraction = String.raw`\d+[/⁄]\d+`;
const quantity = String.raw`(?:\d+\s+${numericFraction}|${numericFraction}|\d*\s*${unicodeFraction}|(?:\d+(?:,\d{3})*)(?:\.\d+)?|\.\d+)`;
const measurementPattern = new RegExp(
  String.raw`^(?<prefix>\s*(?:(?:about|approximately|approx\.?)\s+|[~≈]\s*)?)(?<low>${quantity})(?:\s*(?:[-–—]|\bto\b)\s*(?<high>${quantity}))?\s*(?<usLabel>(?:US|U\.S\.)\s+)?(?<unit>${unitPattern})(?![\p{L}\p{N}_-])\.?(?<rest>.*)$`,
  "iu",
);

function readQuantity(text: string): number {
  const unicode = text.at(-1);
  const fraction = unicode && fractions[unicode];
  if (fraction) return Number(text.slice(0, -1)) + fraction;

  if (!/[/⁄]/.test(text)) return Number(text.replaceAll(",", ""));

  const [first, second] = text.split(/\s+/);
  const [numerator, denominator] = (second ?? first ?? "").split(/[/⁄]/).map(Number);
  if (!denominator || numerator === undefined || (second && numerator >= denominator)) return NaN;
  return (second ? Number(first) : 0) + numerator / denominator;
}

function parseMeasurement(line: string) {
  const groups = measurementPattern.exec(line)?.groups;
  if (!groups) return null;
  const { prefix, low, high, usLabel, unit, rest } = groups;
  if (prefix === undefined || low === undefined || unit === undefined || rest === undefined) return null;
  const source = unitsByName.get(unit.toLowerCase().replace(/\s+/g, " "));
  const min = readQuantity(low);
  const max = high === undefined ? min : readQuantity(high);
  if (!source || (usLabel && source.system !== "us")) return null;
  if (!Number.isFinite(min) || !Number.isFinite(max) || min < 0 || min > max) return null;
  return { prefix, min, max, source, rest };
}

const targets = {
  metric: { mass: [units.kg, units.g, units.mg], volume: [units.l, units.ml] },
  us: { mass: [units.lb, units.oz], volume: [units.gal, units.qt, units.cup, units.tbsp, units.tsp] },
} as const;
const formatAmount = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 4, useGrouping: false });
const ambiguousRemainder = /^\s*(?:\(\s*[\d¼-¾⅐-⅞]|\(?\s*(?:imperial|metric|australian|uk|dry)\b|[+/\d]|(?:plus|minus|less|or)\b|and\s+(?:[.\d¼-¾⅐-⅞]|(?:a|one)\s+half\b))/i;

export function formatIngredient(line: string, system: MeasurementSystem): string {
  if (system === "original") return line;
  const amount = parseMeasurement(line);
  if (!amount || amount.source.system === system) return line;

  // Leave explicit regional measures, alternative sizes, and compound amounts as written.
  if (ambiguousRemainder.test(amount.rest)) return line;

  const baseMin = amount.min * amount.source.factor;
  const baseMax = amount.max * amount.source.factor;
  if (!Number.isFinite(baseMax) || (amount.min > 0 && baseMin === 0)) return line;
  const options = targets[system][amount.source.dimension];
  const target = options.find((unit) => baseMax >= unit.factor) ?? options[options.length - 1]!;
  const min = formatAmount.format(baseMin / target.factor);
  const max = formatAmount.format(baseMax / target.factor);
  const display = min === max ? min : `${min}–${max}`;
  const symbol = target.symbol === "cup" && display !== "1" ? "cups" : target.symbol;
  const rest = amount.rest && !/^[\s,;.)]/.test(amount.rest) ? ` ${amount.rest}` : amount.rest;
  return `${amount.prefix}${display} ${symbol}${rest}`;
}

export function searchIngredientNames(input: string): string[] {
  // A comma between digits in a thousands group belongs to the amount.
  return input.split(/(?<!\d),|,(?!\d{3}(?!\d))/)
    .map((value) => value.trim())
    .map((value) => {
      const amount = parseMeasurement(value);
      return amount && !ambiguousRemainder.test(amount.rest)
        ? amount.rest.trim().replace(/^of(?:\s+|$)/i, "")
        : value;
    })
    .filter(Boolean);
}
