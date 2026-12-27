// @ts-check
/**
 * Module:   text-offers
 * Purpose:  After an owner saves her description: which facts in it belong in
 *           a field, which of them the fields already hold, and which sentence
 *           can then leave the text without losing anything (MEH-2572, Sapir
 *           27/12/2026).
 * Touches:  nothing: pure, no I/O, no i18n (components/dashboard/TextOffers.jsx
 *           owns the copy).
 * Does NOT: change the text or a field, or decide that a text claims kashrut
 *           (the server's `kashrut_text_hidden` does).
 * Related:  lib/about-field-hints.js (the fact rules, shared with the admin
 *           page) · lib/page-fill.js (the assistant's draft as rows) ·
 *           hooks/useTextOffers.js (state and calls).
 * History:  MEH-2572 (creation)
 */
import { ABOUT_HINT_CODES, aboutFieldHints, saysAbout } from "@/lib/about-field-hints";
import { buildRows, canSave } from "@/lib/page-fill";

/**
 * Where each offer leads: `card` is a key of lib/dashboard-edit-anchors.js,
 * `href` a dashboard page. A fact with no entry is not offered to the owner:
 * «vegan» and «24 שעות» fire on one product or one fridge, and «אין משלוחים»
 * already has its row on the dashboard home.
 * @type {Record<string, { card?: string, href?: string }>}
 */
export const OFFER_TARGET = {
  kashrut: { card: "kashrut" },
  payment: { card: "paymentInfo" },
  pickup: { card: "locations" },
  delivery_days: { card: "delivery" },
  delivery_fee: { card: "delivery" },
  lead_time: { card: "delivery" },
  cutoff: { card: "orderWindow" },
  order_days: { card: "orderWindow" },
  year: { card: "ownerStory" },
  experience: { href: "/producer/dashboard/experiences" },
  price: { card: "products" },
  promo: { href: "/producer/dashboard/offer" },
  link: { card: "contact" },
};
const FACT_CODES = ABOUT_HINT_CODES.filter((code) => code !== "kashrut" && OFFER_TARGET[code]);

const SENTENCE_END = /([.!?]+(?:\s+|$)|\n+)/;
/** @param {string} text @returns {string[]} [sentence, separator, sentence, …] */
const split = (text) => text.split(SENTENCE_END);
/** @param {string} text */
const sentencesOf = (text) => split(text).filter((_, i) => i % 2 === 0).map((s) => s.trim()).filter(Boolean);

const AMOUNT = /\d[\d,.]*\s?(?:₪|ש["״]ח|שקל)|₪\s?\d/;
/** What goes stale in a text, and has a place of its own. An amount next to
 * «משלוח» or «תוספת» is a delivery fee or an add-on, not a price.
 * @type {Array<{ code: string, in: (sentence: string) => boolean }>} */
const STALE = [
  { code: "price", in: (s) => AMOUNT.test(s) && !/משלוח|תוספת/.test(s) },
  { code: "promo", in: (s) => /(?<![א-ת])ב?(?:מבצע(?:ים)?|הנחה|הנחות|קופון)(?![א-ת])|1\+1/.test(s) },
  { code: "link", in: (s) => /https?:\/\/|www\.|[\w-]+\.(?:co\.il|com|net|org\.il)(?![\w@])/i.test(s.replace(/\S+@\S+/g, "")) },
];

/** The owner's payload with the names the shared rules read: GET /producers/me
 * leaves the public page's computed flags at their defaults.
 * @param {any} profile */
function asHintProducer(profile) {
  return {
    ...profile,
    offers_pickup: (profile?.locations ?? []).some((/** @type {any} */ l) => l?.kind === "pickup" || l?.kind === "market_stand"),
    has_listed_experience: (profile?.owner_experiences_count ?? 0) > 0,
    has_upcoming_event: (profile?.upcoming_events_count ?? 0) > 0,
  };
}

/** The offers the text itself gives, most important first.
 * @param {any} profile the business as GET /producers/me returns it
 * @returns {string[]} codes of OFFER_TARGET */
export function factOffers(profile) {
  const kashrut = profile?.kashrut_text_hidden ? ["kashrut"] : [];
  // An organizer has no delivery, products or order hours to fill.
  if (profile?.kind === "organizer") return kashrut;
  const sentences = sentencesOf(String(profile?.description || ""));
  const facts = aboutFieldHints(asHintProducer(profile)).filter((code) => FACT_CODES.includes(code));
  const stale = STALE.filter((rule) => sentences.some(rule.in)).map((rule) => rule.code);
  return [...kashrut, ...facts, ...stale];
}

/** The assistant's draft as one-tap offers: only an empty field, never one the
 * page already holds. Not the description itself, and not categories (they
 * decide what else the page asks for, so they are chosen in their card).
 * @param {any} draft @param {any} profile
 * @returns {import("@/lib/page-fill").FillRow[]} */
export function valueOffers(draft, profile) {
  return buildRows(draft, profile).filter(
    (row) => canSave(row) && !row.replaces && !["description", "categories"].includes(row.key),
  );
}

const DAYS = "ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת|[א-ו]['׳]";
/** The only words a sentence may hold besides the fact for it to leave the
 * text. One word outside the list («איסוף עצמי ברעננה») and it stays.
 * @type {Record<string, string>} */
const OWN_WORDS = {
  payment: "תשלום|משלמים|לשלם|אפשר|ניתן|מזומן|ביט|פייבוקס|אשראי|כרטיס|כרטיסי|העברה|בנקאית|גם|או|רק",
  pickup: "איסוף|עצמי|אפשר|ניתן|לאסוף|יש|גם",
  delivery_days: `משלוח|משלוחים|שולחים|יוצאים|מגיעים|יום|ימי|ימים|כל|${DAYS}`,
  delivery_fee: "דמי|עלות|מחיר|משלוח|תוספת|של|הזמנה|הזמנות|מעל|₪|ש[\"״]ח|שקל|שקלים",
  lead_time: "זמן|אספקה|משלוח|תוך|עד|יום|יומיים|ימים|ימי|עסקים|שלושה|ארבעה|חמישה|שבוע",
  cutoff: `מזמינים|הזמנות|הזמנה|להזמנה|למשלוח|משלוח|עד|שעה|יום|לפני|${DAYS}`,
  order_days: `מקבלים|מקבלת|הזמנות|יום|ימי|ימים|עד|${DAYS}`,
  year: "מאז|שנת|הוקם|נוסד|העסק|קיים",
  phone: "טלפון|נייד|להזמנות|הזמנות|וואטסאפ|ווטסאפ|התקשרו|כתבו|לנו|או",
  instagram: "אינסטגרם|עמוד|עקבו|אחרינו|שלנו",
  facebook: "פייסבוק|עמוד|עקבו|אחרינו|שלנו",
  website: "אתר|האתר|שלנו|להזמנות|הזמנות",
  contact_email: "מייל|אימייל|דוא[\"״]ל|כתבו|לנו|להזמנות|הזמנות",
  delivery: "משלוח|משלוחים|שולחים|מגיעים|גם|יש",
  hours: `שעות|פתיחה|פתוח|פתוחים|פתוחה|סגור|סגורים|יום|ימי|ימים|עד|${DAYS}`,
};

/** @param {string} s */
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** @param {string} sentence @param {string} code @param {string[]} values */
function holdsOnly(sentence, code, values) {
  let rest = sentence.replace(/(?<![א-ת])[ובלמ][-־–]/g, " "); // «ו-15₪»
  for (const value of values) rest = rest.replace(new RegExp(escape(value), "gi"), " ");
  const own = new RegExp(`(?<![א-ת])(?:ו|ש|ה|ב|ל|מ|וב|ול|שב|של){0,2}(?:${OWN_WORDS[code]})(?![א-ת])`, "g");
  return !/[א-תa-z]/i.test(rest.replace(own, " "));
}

/** The words of an accepted value as they can stand in the text.
 * @param {{ key: string, value: any } | undefined} row @returns {string[]} */
function wordsOf(row) {
  if (!row || row.key === "hours") return [];
  return (Array.isArray(row.value) ? row.value : [row.value]).map(String);
}

/**
 * The one sentence that says a fact its field already holds, and nothing else.
 * Null when it says more, when two sentences say it, or when nothing would be
 * left of the text.
 * @param {string} text
 * @param {string} code a fact code, or the `key` of an accepted value
 * @param {{ key: string, value: any }} [row] the accepted value
 */
export function movedSentence(text, code, row) {
  if (!OWN_WORDS[code]) return null;
  const values = wordsOf(row);
  const digits = code === "phone" ? values.map((v) => v.replace(/\D/g, "").slice(-7)) : [];
  const all = sentencesOf(text);
  const saying = all.filter((s) => {
    if (digits.length) return digits.some((d) => s.replace(/\D/g, "").includes(d));
    if (values.length) return values.some((v) => s.toLowerCase().includes(v.toLowerCase()));
    return code === "hours" ? /\d{1,2}:\d{2}/.test(s) && holdsOnly(s, code, []) : saysAbout(code, s);
  });
  if (saying.length !== 1 || all.length < 2 || !holdsOnly(saying[0], code, values)) return null;
  return leansOnIt(text, saying[0]) ? null : saying[0];
}

/** «משלוחים יוצאים בכל יום חמישי. לגוש עציון פעם בחודש.»: the next sentence on
 * the line makes no sense without this one, so this one stays.
 * @param {string} text @param {string} sentence */
function leansOnIt(text, sentence) {
  const parts = split(text);
  const at = parts.findIndex((part, i) => i % 2 === 0 && part.trim() === sentence);
  if ((parts[at + 1] ?? "").includes("\n")) return false;
  return /^\s*(?:[ולב][א-ת]{2}|אבל|אך|גם |רק )/.test(parts[at + 2] ?? "");
}

/** The text without one sentence; every other character as written.
 * @param {string} text @param {string} sentence */
export function withoutSentence(text, sentence) {
  const parts = split(text);
  const at = parts.findIndex((part, i) => i % 2 === 0 && part.trim() === sentence);
  if (at === -1) return text;
  const before = parts.slice(0, at);
  const after = parts.slice(at + 2);
  // The line break it ended stays, unless it was a line of its own.
  const own = !before.length || before[before.length - 1].includes("\n");
  if (!own && (parts[at + 1] ?? "").includes("\n")) before[before.length - 1] = `${before[before.length - 1].trimEnd()}\n`;
  return [...before, ...after].join("").trim();
}
