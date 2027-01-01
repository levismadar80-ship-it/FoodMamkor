/**
 * English labels are in sentence case: only the first word and names take a
 * capital (docs/COPY_STYLE.md «English capitals»). Before 24/12/2026 «Sign In»
 * and «Sign up» stood on one screen.
 * Every other capital in a short string has to be on one of the two lists here,
 * so a new name is added on purpose.
 */
import { describe, it, expect } from "vitest";
import en from "../messages/en.json";

// Names whose words are ordinary words too, so they pass only as a phrase.
const PHRASES = [
  "WhatsApp Business", "WhatsApp Help Center", "Google Business Profile", "Google Place", "Google Calendar",
  "Google Sheet", "Google Maps", "VS Code", "Ministry of Health", "Olive Board", "Beit Din Tzedek", "5 Olive St.", "Ha'atzmaut St",
  // Documents, called by their title.
  "Terms of Use", "Privacy Policy", "Accessibility Statement", "Amendment 13",
  // Businesses, regions and a cited article.
  "Ruth's Bakery", "Ruach HaSadeh Bakery", "Lehem VeZman Bakery", "Gindi Farm", "Hanamal Market",
  "the North", "the South", "Carmel Coast", "Hefer Valley", "Tel Aviv", "Fresh-Picked vs Supermarket Produce",
  // Buttons and tabs quoted as they read on the screen.
  "Tap Share, then Add to Home Screen", "In Edit profile", "Choose Authenticate", "in Insights", "Go to Insights", "About and Behind the business",
  "The Take orders on the site", "the My orders page",
  // Kashrut supervisors, called by their name.
  "Badatz Eda Haredit", "Badatz Beit Yosef", "Rabbi Landa", "Rabbi Rubin", "Yoreh Deah", "Rabbi Mahpud",
  "Badatz She'erit Israel", "Badatz Chatam Sofer", "Badatz Kehilot", "Badatz Belz",
];
const WORDS = new Set((
  "Mehamakor Google Apple Meta Facebook Instagram WhatsApp Wolt Waze Claude Haiku Cloudinary Excel Cursor "
  + "Hebrew English Israel Israeli Sephardic Rabbinate Sapir Schnapp Ruth Levi Ruach Meshek Dvir Moshav Ometz Barnea Badatz Chabad Ale Habayta "
  + "Haifa Jerusalem Pardes Hanna Zikhron Ya'akov Be'er Sheva Bat Hefer Galilee Krayot Hadera Carmel Sharon Gush Dan Shfela "
  + "Shabbat Sun Thu Friday Fridays Fri Saturday June Tu BiShvat Rosh Hashana Hashanah Yom Kippur Sukkot Passover Hanukkah Purim"
).split(" "));
const ACRONYMS = new Set(["HACCP", "JSON", "HTML", "HTTPS", "WEBP"]);
// Lists of separate items, each with its own first word; a sample file.
const isList = (key) => /^option_groups\.template_/.test(key) || [
  "settings.products.organize.group_add_placeholder", "settings.products.catalog_sync.template_csv",
].includes(key);
// Longer text is a sentence, not a label.
const LABEL_WORDS = 8;
// The body of the legal pages, where a company's «terms of service» is not ours.
// accessibility.meta_description describes the page and does not name it.
const isLegalBody = (key) => /^(terms|privacy)\.|^accessibility\.meta_description$/.test(key);

const strings = (node, path = []) =>
  typeof node === "string" ? [[path.join("."), node.replaceAll(/<[^<>]{1,40}>|\{\w{1,40}\}/g, "")]]
    : Object.entries(node).flatMap(([key, value]) => strings(value, [...path, key]));

const wordOf = (raw) => (raw.match(/[A-Za-z][A-Za-z']*/)?.[0] ?? "").replace(/'s?$/, "");
const isStray = (raw, before) => {
  const word = wordOf(raw);
  if (/^[A-Z]{4,}$/.test(word)) return !ACRONYMS.has(word);
  const isInside = before !== undefined && /[A-Za-z&,'•]$/.test(before);
  return isInside && /^[A-Z][a-z']+$/.test(word) && /^[A-Z]/.test(raw) && !word.startsWith("I'") && !WORDS.has(word);
};

/** Capitals inside a short string, after a word that does not end a sentence. */
function strayCapitals(all) {
  return all.flatMap(([key, text]) => {
    if (isList(key)) return [];
    const words = PHRASES.reduce((rest, name) => rest.replaceAll(name, "•"), text).trim().split(/[\s-]+/);
    if (words.length > LABEL_WORDS) return [];
    return words.filter((raw, i) => isStray(raw, words[i - 1]))
      .map((raw) => `${key}: «${text}» (${wordOf(raw)})`);
  });
}

describe("English labels", () => {
  it("are in sentence case", () => {
    expect(strayCapitals(strings(en))).toEqual([]);
  });

  it("call our legal pages by their titles", () => {
    const wrong = /terms of service|terms of use|privacy policy|accessibility statement/i;
    const titles = /Terms of Use|Privacy Policy|Accessibility Statement/g;
    expect(strings(en).filter(([key, text]) => !isLegalBody(key) && wrong.test(text.replaceAll(titles, "")))).toEqual([]);
  });

  it.each([
    "Sign In", "Sign Up", "Log In", "Admin Panel", "Mehamakor Admin", "Natural Soaps", "Spices & Herbs", "Ready-Made Foods",
    "EXPERIENCES", "EVENTS · Close to home", "SEO, GEO and AI Visibility", "Editors' Pick", "FAQ for Businesses",
  ])("the check catches «%s»", (label) => {
    expect(strayCapitals([["x", label]])).not.toEqual([]);
  });
});
