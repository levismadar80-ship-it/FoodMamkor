// @ts-check
/**
 * Module:   product-group-icons
 * Purpose:  Which icon a product group shows (MEH-3055, Sapir 28/12/2026): the
 *           owner's own pick, or else one matched from the group's name, or
 *           none. Shared by the chips on the business page and the picker in
 *           the dashboard, so the two never disagree.
 * Touches:  nothing (data and pure functions).
 * Does NOT: draw anything. The drawings are one file,
 *           public/icons/product-groups.svg, built by
 *           scripts/build-group-icons.mjs and shown by
 *           components/icons/GroupIcon.jsx.
 *
 * What the server keeps on a group (`icon`): absent or null = match by name,
 * NO_ICON = the owner chose none, else an id from GROUP_ICONS.
 */

/** Stored when the owner chose «בלי אייקון». */
export const NO_ICON = "none";

/**
 * In the picker's order. `words` are the beginnings of Hebrew words; one that
 * ends with «$» must be the whole word. `weak` icons say how a thing is packed,
 * not what it is, so any other match wins («מארזי דבש» is honey).
 * @type {{ id: string, words: string[], weak?: boolean }[]}
 */
export const GROUP_ICONS = [
  { id: "bread", words: ["לחם", "לחמ", "חלה$", "חלות", "פיתה", "פיתות", "בייגל", "בגט", "פוקאצ", "מאפה", "מאפים", "מאפי$", "בורקס", "קרואסון"] },
  { id: "cake", words: ["עוגה", "עוגת", "עוגות", "טורט", "פאי$", "פאים", "טארט", "קיש$", "קישים"] },
  { id: "cookie", words: ["עוגיה", "עוגיי", "עוגיות", "ביסקוט", "אלפחורס", "מקרון", "מקרונים"] },
  { id: "muffin", words: ["מאפין", "מאפינס", "קאפקייק", "קינוח אישי", "קינוחים אישיים"] },
  { id: "roulade", words: ["רולד", "פסים ורולד", "שבלול", "רוגלך", "רוגעלך"] },
  { id: "dessert-cup", words: ["קינוח", "כוסות", "מוס$", "פודינג", "מתוקים"] },
  { id: "chocolate", words: ["שוקולד", "פרלינ", "ממתק", "סוכרי"] },
  { id: "ice-cream", words: ["גליד", "סורבה", "ארטיק"] },
  { id: "apple", words: ["פרי$", "פירות", "תפוח"] },
  { id: "cherries", words: ["קינוחי פירות", "דובדבן", "דובדבנ", "תותים", "תות$"] },
  { id: "carrot", words: ["ירק$", "ירקות", "גזר"] },
  { id: "leaf", words: ["תבלין", "תבלינ", "עשבי", "זעתר", "עלים", "עלי$", "חליט"] },
  { id: "pepper", words: ["חריף", "חריפ", "פלפל", "סחוג", "צ'ילי"] },
  { id: "soy", words: ["סויה", "טמפה", "טופו"] },
  { id: "warm-bowl", words: ["טמפה ברטב", "טמפה ברוטב", "מוקפץ", "מוקפצ", "אורז", "נודלס"] },
  { id: "bowl", words: ["גרנול", "סלט", "קער", "מוזלי", "דגני בוקר"] },
  { id: "soup", words: ["מרק$", "מרקים", "מרקי$"] },
  { id: "pot", words: ["תבשיל", "בישול", "מבושל", "אוכל מוכן", "ארוח", "קדיר", "עיקרי"] },
  { id: "sandwich", words: ["כריך", "כריכ", "סנדוויצ", "סנדוויץ", "המבורגר"] },
  { id: "pizza", words: ["פיצה", "פיצות"] },
  { id: "cheese", words: ["גבינ", "חלבי$", "יוגורט", "לבנה$"] },
  { id: "egg", words: ["ביצה$", "ביצים", "ביצי$"] },
  { id: "meat", words: ["בשר", "נקניק", "עוף$", "עופות", "קבב"] },
  { id: "fish", words: ["דג$", "דגים", "דגי$", "סלמון", "הרינג"] },
  { id: "oil", words: ["שמן", "שמנ", "זית$", "זיתים", "זיתי$"] },
  { id: "honey", words: ["דבש", "כוורת", "מכוורת"] },
  { id: "jar", words: ["ריבה", "ריבות", "ממרח", "רוטב", "רטב", "חמוצים", "מוחמצ", "כבוש", "טחינה", "חומוס", "מטבל", "שימור"] },
  { id: "nuts", words: ["אגוז", "שקד", "פיצוח", "בוטנ", "פיסטוק"] },
  { id: "grains", words: ["קמח", "דגן$", "דגנים", "קטני", "חיטה", "פסטה", "פסטות", "קרקר", "גריסי"] },
  { id: "coffee", words: ["קפה"] },
  { id: "tea", words: ["תה$", "חליטות תה"] },
  { id: "wine", words: ["יין", "יינות", "ליקר", "אלכוהול"] },
  { id: "beer", words: ["בירה", "בירות", "סיידר"] },
  { id: "drink", words: ["שתיי", "שתיה", "משקה", "משקאות", "מיץ", "מיצים", "מיצי$", "קומבוצ", "לימונדה"] },
  { id: "tray", words: ["מגש", "אירוח", "קייטרינג"] },
  { id: "basket", words: ["פיקניק", "סל$", "סלי$", "סלים", "סלסל"] },
  { id: "workshop", words: ["סדנ", "קורס", "הרצא"] },
  { id: "plant", words: ["שתיל", "עציץ", "עציצ", "צמחים"] },
  { id: "flower", words: ["פרח", "זר$", "זרים"] },
  { id: "soap", words: ["סבון", "סבונ", "קוסמט", "טיפוח", "קרם$", "קרמים"] },
  { id: "gift", words: ["מתנ", "שי$"], weak: true },
  { id: "package", words: ["מארז", "חביל", "ערכ"], weak: true },
];

/**
 * More words for the search only, by meaning: the occasion, the diet, the
 * taste, other names. They never choose an icon for a group by themselves,
 * since «שבת» or «טבעוני» fits several.
 * @type {Record<string, string>}
 */
const SEARCH_WORDS = {
  bread: "שבת מחמצת כיכר לחמניות אפייה טוסט בוקר",
  cake: "יום הולדת חגיגה אפייה מתוק אירועים",
  cookie: "חטיף אפייה מתוק נשנוש",
  muffin: "אפייה מתוק אישי",
  roulade: "שמרים אפייה מתוק קינמון",
  "dessert-cup": "אישי מתוק",
  chocolate: "קקאו טראפל בונבון מתוק",
  "ice-cream": "קר קיץ קפוא מתוק",
  apple: "בריא טבעוני קטיף חקלאי משק",
  cherries: "פירות יער קיץ",
  carrot: "בריא טבעוני צמחוני אורגני חקלאי משק",
  leaf: "ירוק צמחי טבעי אורגני טבעוני תיבול נענע",
  pepper: "פיקנטי תיבול",
  soy: "טבעוני חלבון צמחי תחליפי בשר",
  "warm-bowl": "אסייתי חם צהריים",
  bowl: "בריא בוקר קר",
  soup: "חורף חם",
  pot: "חם ביתי שבת צהריים ערב",
  sandwich: "טוסט לחמנייה בוקר צהריים",
  pizza: "איטלקי בצק מאפה",
  cheese: "חלב חמאה מחלבה שבועות",
  egg: "לול חופש בוקר חלבון",
  meat: "קצב על האש סטייק הודו תרנגול חלבון",
  fish: "ים מעושן חלבון",
  oil: "בקבוק כתית",
  honey: "דבורים סילאן ראש השנה מתוק",
  jar: "קופסה סלטים כבושים מלפפונים קונפיטורה",
  nuts: "חטיף נשנוש פירות יבשים טו בשבט",
  grains: "אורז קינואה יבשים מזווה",
  coffee: "אספרסו בוקר חם",
  tea: "צמחים חם",
  wine: "שבת קידוש יקב כוס חגיגה",
  beer: "מבשלה אלכוהול",
  drink: "קר סודה סחוט שייק קפה קר",
  tray: "אירועים מסיבה ארוחה אוכל",
  basket: "טיול קניות שוק",
  workshop: "שף בישול לימוד חוויה פעילות ילדים",
  plant: "גינה משתלה ירוק",
  flower: "זר שבת אהבה גינה",
  soap: "רחצה טבעי יופי גוף",
  gift: "יום הולדת חג חגים הפתעה",
  package: "קופסה משלוח מבצע חג",
};

const IDS = new Set(GROUP_ICONS.map((i) => i.id));

/** «ו», «ה», «ב», «ל», «מ», «ש», «כ» in front of a word are not part of it. */
const PREFIX = /^[והבלמשכ]/;

/** @param {string} text a name from some word on @param {string} word an entry of `words` */
const startsWith = (text, word) => (word.endsWith("$") ? `${text} `.startsWith(`${word.slice(0, -1)} `) : text.startsWith(word));

/** The longest match at the start of the text. @param {string} text @param {boolean} weak @returns {string | null} */
function iconAt(text, weak) {
  const matches = GROUP_ICONS.filter((icon) => Boolean(icon.weak) === weak).flatMap((icon) =>
    icon.words.filter((word) => startsWith(text, word)).map((word) => ({ id: icon.id, size: word.length })),
  );
  matches.sort((one, two) => two.size - one.size);
  return matches[0]?.id ?? null;
}

/**
 * The icon for a group's name: the first word that means something, and on the
 * same word the longest match («טמפה ברטבים» before «טמפה»). Whole beginnings
 * of words only: a match inside a word gives wrong icons («תה» in «תהליך»).
 * @param {string} name @returns {string | null}
 */
export function iconFromName(name) {
  const words = String(name || "").replace(/[׳’`]/g, "'").split(/[^\p{L}\p{N}']+/u).filter(Boolean);
  // From each word on: as written, and only then without a prefix letter.
  const texts = words.map((_, i) => words.slice(i).join(" ")).flatMap((text) => (PREFIX.test(text) ? [text, text.slice(1)] : [text]));
  for (const weak of [false, true]) {
    for (const text of texts) {
      const icon = iconAt(text, weak);
      if (icon) return icon;
    }
  }
  return null;
}

/**
 * The icon a group shows, or null. An id this version does not know is read as
 * no pick, so the name decides.
 * @param {{ name: string, icon?: string | null }} group @returns {string | null}
 */
export function groupIcon(group) {
  if (group.icon === NO_ICON) return null;
  return group.icon && IDS.has(group.icon) ? group.icon : iconFromName(group.name);
}

/** The parts of a search or a name, in lower case. @param {string} text */
const searchParts = (text) => String(text || "").toLowerCase().replace(/[׳’`]/g, "'").split(/[^\p{L}\p{N}']+/u).filter(Boolean);

/**
 * The icons one typed word finds. Two letters that are a whole word somewhere
 * find only that («קר» is cold, not «קרואסון»); a longer word is a beginning.
 * With no match, the word is tried without a prefix letter («לשבת»).
 * @param {string} part @param {{ id: string, known: string[], words: string[] }[]} icons @returns {string[]}
 */
function idsFor(part, icons) {
  const exact = part.length === 2 ? icons.filter((icon) => icon.known.includes(part)) : [];
  const found = exact.length > 0 ? exact : icons.filter(({ known, words }) => known.some((word) => word.startsWith(part)) || words.some((word) => startsWith(part, word)));
  if (found.length === 0 && part.length > 2 && PREFIX.test(part)) return idsFor(part.slice(1), icons);
  return found.map((icon) => icon.id);
}

/**
 * The icons a search in the picker keeps, in the picker's order. Found by the
 * icon's own name, by the words that match a group to it («ריבה» finds the
 * jar) and by SEARCH_WORDS («שבת» finds the bread and the wine). Of several
 * words, the icons that fit the most of them stay: «עוגת שוקולד» gives both,
 * «על האש» only the meat. A single letter counts only when it is the whole search.
 * @param {string} query @param {(id: string) => string} nameOf the icon's name on the screen
 */
export function searchGroupIcons(query, nameOf) {
  const all = searchParts(query);
  if (all.length === 0) return GROUP_ICONS;
  const long = all.filter((part) => part.length > 1);
  const icons = GROUP_ICONS.map(({ id, words }) => ({ id, words, known: [nameOf(id), SEARCH_WORDS[id], ...words].flatMap(searchParts) }));
  const hits = (long.length > 0 ? long : all).flatMap((part) => idsFor(part, icons));
  const fits = (/** @type {string} */ id) => hits.filter((hit) => hit === id).length;
  const most = Math.max(1, ...hits.map(fits));
  return GROUP_ICONS.filter(({ id }) => fits(id) === most);
}
