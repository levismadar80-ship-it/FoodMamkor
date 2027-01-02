/**
 * A guide that says «לחצו על …» names a button. When the button is renamed the
 * guide still sends the owner to the old name, and nothing else notices
 * (Sapir 24/12/2026, MEH-4407). So every name in «» in the guides, and every
 * button the AI helper names, is a text the site itself shows.
 *
 * What it does not see: a name that two texts share. Renaming only one of them
 * leaves the other, and the guide still passes.
 *
 * DISCRIMINATION: rename a button in he.json and the guide that quotes it
 * fails, by its message key («a renamed button» below shows it).
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import he from "../messages/he.json";

const GUIDE = /^(guides|orders_guide)\./;

/**
 * Quoted in a guide, and not the name of anything on the site: what the owner
 * writes herself, or a name in another app. A button never goes here.
 */
const NOT_A_NAME_ON_THE_SITE = new Set([
  "?",
  "כשר לפסח",
  "שמן זית",
  "הקופסאות במקרר ליד הדלת",
  "הדוכן השלישי מהכניסה",
  "צפון",
  "אשמח להזמין לאיסוף ב״שוק הנמל״ ביום שלישי 8.12",
  "לחם מחמצת חיפה",
  "איפה קונים [מה שאתם מוכרים] ב[עיר]?",
  // A line the business writes about its own payment terms.
  "לעוגות מעוצבות: מקדמה של 30% בהזמנה",
]);
// Whole sentences in quotes are examples of a business's own text.
const EXAMPLE_KEYS = /^guides\.business_story\.body\.s4\./;

function strings(node, key = "", out = []) {
  if (typeof node === "string") out.push([key, node]);
  else if (node && typeof node === "object") for (const [k, v] of Object.entries(node)) strings(v, key ? `${key}.${k}` : k, out);
  return out;
}

const plain = (s) => s.split(/<[^<>]+>|[<>\u2066-\u2069]/).join("").replace(/״/g, '"').replace(/׳/g, "'").replace(/\s+/g, " ").trim().replace(/[.:]$/, "");

/** The texts the site shows, and the titles of the guides themselves. */
function shownTexts(messages) {
  return new Set(strings(messages).filter(([k]) => !GUIDE.test(k) || /^guides\.[^.]+\.title$/.test(k)).map(([, v]) => plain(v)));
}

/** A name counts when the site shows it, alone or with more after it («כל ההזמנות של {day}», «… (לא חובה)»). */
function isShown(name, shown) {
  const n = plain(name);
  if (shown.has(n)) return true;
  return [...shown].some((s) => s.startsWith(`${n} `) || s.startsWith(`${n},`));
}

function unknownNames(messages) {
  const shown = shownTexts(messages);
  return strings(messages)
    .filter(([k]) => GUIDE.test(k) && !EXAMPLE_KEYS.test(k))
    .flatMap(([k, v]) => [...v.matchAll(/"([^"]+)"/g)].map((m) => [k, m[1]]))
    .filter(([, name]) => !name.startsWith("{") && !NOT_A_NAME_ON_THE_SITE.has(name) && !isShown(name, shown))
    .map(([k, name]) => `${k}: "${name}"`);
}

const BUTTON = /(?:לחצו על|כפתור) ['"]([^'"]+)['"]/g;

describe("names quoted in the guides", () => {
  it("are names the site shows", () => {
    expect(unknownNames(he)).toEqual([]);
  });

  it("a renamed button fails the guide that quotes it", () => {
    const renamed = structuredClone(he);
    const swap = (node) => {
      for (const [k, v] of Object.entries(node)) {
        if (v === "קבלת הזמנות" || v === "לקבל הזמנות באתר") node[k] = "פתיחת הזמנות";
        else if (v && typeof v === "object") swap(v);
      }
    };
    swap(renamed);
    expect(unknownNames(renamed).join("\n")).toContain("orders_guide.setup_4: \"לקבל הזמנות באתר\"");
  });
});

/** In the helper's instructions, and not a name on the site: examples of what a business writes. */
const HELPER_EXAMPLES = new Set(["כל שלישי 11:00–18:00", "העסק שלך"]);
const ANSWERS = "backend/app/data/chat_answers.json";
/** «בחופשה» is shown as «בחופשה · חוזרים ב…», which starts with the word. */
describe("buttons the AI helper names", () => {
  const shown = shownTexts(he);
  // The prompt is text inside Python, so it is read as text on purpose.
  const prompt = fs.readFileSync(path.resolve(__dirname, "../../backend/app/services/chat_shared.py"), "utf8");
  // The help page's own answers need no row here: the helper gets them from he.json.
  const written = strings(JSON.parse(fs.readFileSync(path.resolve(__dirname, "../..", ANSWERS), "utf8"))).map(([, text]) => text).join("\n");
  const sources = { [`chat_shared.py and ${ANSWERS}`]: `${prompt}\n${written}`, "chat.answers": JSON.stringify(he.chat.answers).replace(/\\"/g, '"') };

  for (const [where, source] of Object.entries(sources)) {
    it(`${where}: every button is on the site`, () => {
      const names = [...source.matchAll(BUTTON)].map((m) => m[1]);
      expect(names.length).toBeGreaterThan(0);
      expect(names.filter((n) => !isShown(n, shown))).toEqual([]);
    });
  }

  it("every «name» in its facts is on the site", () => {
    // The facts only: the comments and the code around them quote other things.
    const facts = ["SYSTEM_PROMPT", "RESCUE_KNOWLEDGE_TEMPLATE"].map((name) => prompt.split(`${name} = """`)[1].split('"""')[0]).concat(written).join("\n");
    const names = [...facts.matchAll(/"([^"]+)"/g)].map((m) => m[1]).filter((n) => !HELPER_EXAMPLES.has(n));
    expect(names.length).toBeGreaterThan(10);
    expect(names.filter((n) => !isShown(n, shown))).toEqual([]);
  });
});
