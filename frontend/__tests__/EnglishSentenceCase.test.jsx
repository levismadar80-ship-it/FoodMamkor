/**
 * English labels are in sentence case: only the first word and names take a
 * capital (docs/COPY_STYLE.md «English capitals»). Before 24/12/2026 «Sign In»
 * and «Sign up» stood on one screen.
 * A word counts as a name's mistake only when en.json itself writes it in
 * small letters at least three times, so place and business names pass alone.
 */
import { describe, it, expect } from "vitest";
import en from "../messages/en.json";

// Names, by whole phrase: a new one is added here on purpose.
const NAMES = [
  "Mehamakor", "Facebook", "WhatsApp Business", "WhatsApp Help Center",
  "Google Business Profile", "Google Place ID", "Google Calendar", "Google Sheet",
  // Documents, called by their title.
  "Terms of Use", "Privacy Policy", "Accessibility Statement",
  // Businesses, places and a cited article.
  "Ruth's Bakery", "Ruach HaSadeh Bakery", "Lehem VeZman Bakery", "Gindi Farm", "Hanamal Market",
  "Fresh-Picked vs Supermarket Produce",
  // Buttons and tabs quoted as they read on the screen.
  "Tap Share, then Add to Home Screen", "In Edit profile", "numbers in Insights", "About and Behind the business", "The Take orders on the site",
];
// Lists of separate items, each with its own first word; a sample file.
const LISTS = new Set([
  "settings.products.organize.group_add_placeholder", "option_groups.template_remove_options",
  "settings.products.catalog_sync.template_csv",
]);

const strings = (node, path = []) =>
  typeof node === "string" ? [[path.join("."), node.replace(/<[^>]+>|\{[^{}]*\}/g, "")]]
    : Object.entries(node).flatMap(([key, value]) => strings(value, [...path, key]));

const ordinary = (all) => {
  const seen = new Map();
  for (const [, text] of all) for (const [word] of text.matchAll(/\b[a-z]{3,}\b/g)) seen.set(word, (seen.get(word) ?? 0) + 1);
  return (word) => (seen.get(word.toLowerCase()) ?? 0) >= 3;
};

/** Capitalised ordinary words after a word that does not end a sentence. */
function strayCapitals(all) {
  const isOrdinary = ordinary(all);
  return all.flatMap(([key, text]) => {
    if (LISTS.has(key)) return [];
    const words = NAMES.reduce((t, name) => t.replaceAll(name, "•"), text).trim().split(/\s+/);
    if (words.length < 2 || words.length > 8) return [];
    return words.slice(1)
      .filter((word, i) => /^[A-Z][a-z]+\W*$/.test(word) && /[a-z&,']$/.test(words[i]) && isOrdinary(word.replace(/\W/g, "")))
      .map((word) => `${key}: «${text}» (${word})`);
  });
}

describe("English labels", () => {
  it("are in sentence case", () => {
    expect(strayCapitals(strings(en))).toEqual([]);
  });

  it("the check catches a label in title case", () => {
    expect(strayCapitals([...strings(en), ["x", "My Dashboard"], ["y", "Bread & Baking"]])).toHaveLength(2);
  });
});
