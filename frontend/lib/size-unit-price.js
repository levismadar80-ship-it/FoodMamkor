// @ts-check
/**
 * Module:   size-unit-price
 * Purpose:  What a size of a product comes to per kilo, liter or piece, so the
 *           sizes can be compared («פח 5 ליטר» is 52 a liter, «פח 1 ליטר» 65).
 *           The amount is read from the size's own name; owners type it freely.
 *           A product without sizes: from its own name («דבש הדרים 500 גרם»),
 *           per kilo or liter, or 100 grams or ml below it (the unit-price
 *           regulations of the Consumer Protection Law).
 * Does NOT: guess. A name that says anything besides a container and one amount
 *           (a gift box, a range «6-8 יחידות», «שתי תבניות») gives no number.
 * Related:  components/public/ProductVariantsBlock.jsx (draws it per size) ·
 *           components/public/NameUnitPrice.jsx (for a product without sizes)
 * History:  MEH-4467 (creation, Sapir 28/12; a product's own name, 30/12)
 */

// Input vocabulary in owner-entered names, independent of the reader's locale.
import terms from "./size-terms.json";

const CONTAINERS = new Set(terms.containers);
/** @type {Record<string, number>} */
const MULTIPLE = terms.multiples;
/** @type {Record<string, number>} */
const FRACTIONS = terms.fractions;
const AMOUNT = String.raw`\d{1,3}(?:,\d{3})+|\d+(?:[.,]\d+)?|\d+/\d+|${Object.keys(FRACTIONS).join("|")}`;
/** Each unit: its dimension, and how many base units (gram, ml, piece) it is. */
const UNITS = /** @type {[RegExp, "g" | "ml" | "piece", number][]} */ ([
  [/^(?:ק[״"']?ג|קילו|קילוגרם|kg)$/i, "g", 1000],
  [/^(?:גרם|גר['׳]?|ג['׳]|g|gr|gram|grams)$/i, "g", 1],
  [/^(?:ליטר|ל['׳]|l|liter|litre|liters|litres)$/i, "ml", 1000],
  [/^(?:מ[״"']?ל|מיליליטר|ml)$/i, "ml", 1],
  [/^(?:יחידות|יח['׳]?|כדורים|pieces|units|pcs)$/i, "piece", 1],
]);
const HELD = new RegExp(String.raw`^(${AMOUNT}) ?([^\s\d]+)(?: ${terms.promotion})?$`, "i");

/**
 * The name with its first words taken off: how many, the containers, «של».
 * @param {string} text  words with one space between them
 */
function heldIn(text) {
  const words = text.split(" ");
  const times = Object.hasOwn(MULTIPLE, words[0]) ? words.shift() : undefined;
  while (words.length > 1 && CONTAINERS.has(words[0].toLowerCase())) words.shift();
  if (words[0] === terms.of) words.shift();
  return { times, match: HELD.exec(words.join(" ")) };
}

/** One space between words, no direction marks. @param {unknown} name */
function cleanName(name) {
  return String(name ?? "").replace(/[\u200e\u200f\u2066-\u2069]/g, "").replace(/\s+/g, " ").trim();
}

/** @param {string} text */
function numberIn(text) {
  if (Object.hasOwn(FRACTIONS, text)) return FRACTIONS[text];
  if (/\.\d{3}$/.test(text)) return NaN; // «1.000»: one, or a thousand
  const [first, ...rest] = text.split(",");
  const thousands = rest.length > 0 && first.length <= 3 && rest.every((part) => /^\d{3}$/.test(part));
  if (thousands) return Number(first + rest.join(""));
  const [top, bottom] = text.split("/");
  return bottom ? Number(top) / Number(bottom) : Number(text.replace(",", "."));
}

/**
 * How much a size holds, or null when its name does not say it plainly.
 * @param {string} name
 * @returns {{ kind: "g" | "ml" | "piece", amount: number } | null}
 */
export function sizeAmount(name) {
  const text = cleanName(name);
  const { times: multiple, match } = heldIn(text);
  if (!match) return null;
  const [, amount, word] = match;
  const unit = UNITS.find(([re]) => re.test(word));
  // «זוג 2 יחידות» says two twice.
  if (!unit || (multiple && unit[1] === "piece")) return null;
  const total = numberIn(amount) * unit[2] * (multiple ? MULTIPLE[multiple] : 1);
  return Number.isFinite(total) && total > 0 ? { kind: unit[1], amount: total } : null;
}

const KILO = 1000;
const HUNDRED = 100;

/** @param {"g" | "ml" | "piece"} kind @param {boolean} big */
function comparisonUnit(kind, big) {
  if (kind === "piece") return /** @type {const} */ ({ per: 1, unit: "unit" });
  if (big) return /** @type {const} */ ({ per: KILO, unit: kind === "g" ? "kg" : "liter" });
  return /** @type {const} */ ({ per: HUNDRED, unit: kind === "g" ? "100g" : "100ml" });
}

/**
 * The price of each size per one unit, by the size's id. All sizes that are
 * measured alike use ONE unit: kilo or liter once any of them reaches it, else
 * 100 grams or ml. Empty unless two sizes at least can be compared.
 * @param {{ id: string, name: string, shekels: number | string | null | undefined }[]} sizes
 * @returns {Record<string, { shekels: number, unit: "kg" | "100g" | "liter" | "100ml" | "unit" }>}
 */
export function sizeUnitPrices(sizes) {
  const read = sizes.flatMap((size) => {
    const holds = sizeAmount(size.name);
    const shekels = size.shekels === null || size.shekels === undefined || size.shekels === "" ? NaN : Number(size.shekels);
    return holds && shekels > 0 ? [{ id: size.id, shekels, ...holds }] : [];
  });
  /** @type {ReturnType<typeof sizeUnitPrices>} */
  const out = {};
  for (const kind of /** @type {const} */ (["g", "ml", "piece"])) {
    const alike = read.filter((size) => size.kind === kind);
    if (new Set(alike.map((size) => size.amount)).size < 2) continue;
    const big = alike.some((size) => size.amount >= KILO);
    const { per, unit } = comparisonUnit(kind, big);
    for (const size of alike) out[size.id] = { shekels: Math.round((size.shekels / size.amount) * per * 100) / 100, unit };
  }
  return out;
}

/** The amount that closes a product's name: «דבש הדרים 500 גרם», «שמן זית (750 מ״ל)». */
const CLOSING = new RegExp(String.raw`^(.*[^\s]) \(?((?:${AMOUNT}) ?[^\s\d()]+)\)?$`, "i");
/** A name before the amount: words and plain marks. «~», «+» or a digit makes the amount another number. */
const PLAIN_NAME = /^[\p{L}\s.,:;'"׳״()-]+$/u;
const UNSURE = new Set(terms.unsure);

/** Several packs, a second amount, or «about». @param {string} word */
function changesAmount(word) {
  return UNSURE.has(word)
    || terms.severalStarts.some((start) => word.startsWith(start))
    || UNITS.some(([re]) => re.test(word));
}

/**
 * The price per kilo or liter (from one up), else per 100 grams or ml, of a
 * product whose own name ends with what it holds. Null when the name holds any
 * other digit, says several or «about», or counts pieces.
 * @param {string} name
 * @param {number | null} shekels
 * @returns {{ shekels: number, unit: "kg" | "100g" | "liter" | "100ml" | "unit" } | null}
 */
export function nameUnitPrice(name, shekels) {
  if (!shekels || !(shekels > 0)) return null;
  const [, before, closing] = CLOSING.exec(cleanName(name)) ?? [];
  if (!closing || !PLAIN_NAME.test(before)) return null;
  // «ק״ג» keeps its mark inside the word; the marks around a word are dropped.
  const words = before.toLowerCase().split(/[\s.,:;()-]+/).filter(Boolean);
  if (words.some(changesAmount)) return null;
  const holds = sizeAmount(closing);
  if (!holds || holds.kind === "piece") return null;
  const { per, unit } = comparisonUnit(holds.kind, holds.amount >= KILO);
  return { shekels: Math.round((shekels / holds.amount) * per * 100) / 100, unit };
}
