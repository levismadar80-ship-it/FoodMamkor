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
import { buildRows, canSave, same } from "@/lib/page-fill";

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

const SENTENCE_END = /((?<![.!?])[.!?]+(?:\s+|$)|(?<!\s)\n+)/;
/** @param {string} text @returns {string[]} [sentence, separator, sentence, …] */
const splitSentences = (text) => text.split(SENTENCE_END);
/** @param {string} text */
const sentencesOf = (text) => splitSentences(text).filter((_, i) => i % 2 === 0).map((s) => s.trim()).filter(Boolean);

/** A clause that says no («אין איסוף עצמי») is not a fact to add. */
const SAYS_NO = /(?<![א-ת])ו?(?:לא|אין|בלי|ללא|איננו|אינה|אינם)(?![א-ת])/;
/** @param {string} text */
const saidYes = (text) => text.split(/([,;.!?\n])/).map((part) => (SAYS_NO.test(part) ? " " : part)).join("");

const AMOUNT = /(?<![\d,.])\d[\d,.]*\s?(?:₪|ש["״]ח|שקל)|₪\s?\d/; // guard-ok: reads the shekel sign in Hebrew text the owner typed
/** What goes stale in a text, and has a place of its own. An amount next to
 * «משלוח», «תוספת» or «מינימום» is a fee, an add-on or a threshold, not a price.
 * @type {Array<{ code: string, in: (sentence: string) => boolean }>} */
const STALE = [
  { code: "price", in: (s) => AMOUNT.test(s) && !/משלוח|תוספת|מינימ|מעל|החל מהזמנה/.test(s) },
  { code: "promo", in: (s) => /(?<![א-ת])ב?(?:מבצע(?:ים)?|הנחה|הנחות|קופון)(?![א-ת])|1\+1/.test(s) },
  { code: "link", in: (s) => /https?:\/\/|www\.|(?<![\w-])[\w-]+\.(?:co\.il|com|net|org\.il)(?![\w@])/i.test(s.replace(/(?<!\S)\S+@\S+/g, "")) },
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
  const description = saidYes(String(profile?.description || ""));
  const sentences = sentencesOf(description);
  const facts = aboutFieldHints({ ...asHintProducer(profile), description }).filter((code) => FACT_CODES.includes(code));
  const stale = STALE.filter((rule) => sentences.some(rule.in)).map((rule) => rule.code);
  return [...kashrut, ...facts, ...stale];
}

/** The assistant's draft as one-tap offers: only an empty field, never one the
 * page already holds. Not the description itself, and not categories (they
 * decide what else the page asks for, so they are chosen in their card).
 * @param {any} draft @param {any} profile
 * @returns {import("@/lib/page-fill").FillRow[]} */
export function valueOffers(draft, profile) {
  // The main contact button alone: its channel must be on the page already,
  // not only in this draft, because each row is accepted by itself.
  const method = { primary_contact_method: draft?.primary_contact_method };
  const button = buildRows(method, profile).some((row) => row.key === "primary_contact_method");
  return buildRows(draft, profile).filter(
    (row) => canSave(row) && !row.replaces && !["description", "categories"].includes(row.key)
      && (row.key !== "primary_contact_method" || button),
  );
}

const DAY_NAMES = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];
/** Stored under the code the server uses (backend schemas PAYMENT_METHODS). */
const METHOD_WORDS = { bit: /ביט/, paybox: /פייבוקס/, cash: /מזומן/, credit_card: /אשראי|כרטיס/, bank_transfer: /העברה/ };

/**
 * Facts whose every detail can be compared with the field: `words` are all the
 * sentence may hold, `held` says the field has each of them. A fee with tiers,
 * an order cutoff or a range of days cannot be compared for sure, so those
 * sentences are never offered for removal.
 * @type {Record<string, { words: string, held: (sentence: string, profile: any) => boolean }>}
 */
const COMPARED = {
  payment: {
    words: "תשלום|משלמים|לשלם|אפשר|ניתן|מזומן|ביט|פייבוקס|אשראי|כרטיס|כרטיסי|העברה|בנקאית|גם|או",
    held: (sentence, profile) => {
      const have = profile?.payment_info?.methods ?? [];
      const named = Object.entries(METHOD_WORDS).filter(([, word]) => word.test(sentence));
      return named.length > 0 && named.every(([code]) => have.includes(code));
    },
  },
  pickup: {
    words: "איסוף|עצמי|אפשר|ניתן|לאסוף|יש|גם",
    held: (_sentence, profile) => asHintProducer(profile).offers_pickup,
  },
  delivery_days: {
    words: `משלוח|משלוחים|שולחים|יוצאים|מגיעים|יום|ימי|ימים|כל|${DAY_NAMES.join("|")}`,
    held: (sentence, profile) => {
      if (!profile?.offers_delivery) return false;
      const areas = [...(profile.delivery_areas ?? []), ...(profile.delivery_zones ?? [])];
      const have = areas.flatMap((/** @type {any} */ area) => [...(area.delivery_days ?? []), area.delivery_day]);
      const named = DAY_NAMES.filter((day) => sentence.includes(day));
      return named.length > 0 && named.every((day) => have.includes(day));
    },
  },
  year: {
    words: "מאז|שנת|הוקם|נוסד|העסק|קיים",
    held: (sentence, profile) => (sentence.match(/\d+/g) ?? []).join() === String(profile?.established_year),
  },
};

/** What may stand around a value the owner accepted, by its field.
 * @type {Record<string, string>} */
const AROUND = {
  phone: "טלפון|נייד|להזמנות|הזמנות|התקשרו|לנו",
  instagram: "אינסטגרם|עמוד|עקבו|אחרינו|שלנו",
  facebook: "פייסבוק|עמוד|עקבו|אחרינו|שלנו",
  website: "אתר|האתר|שלנו|להזמנות|הזמנות",
  contact_email: "א?מייל|דוא[\"״]ל|כתבו|לנו|להזמנות|הזמנות",
  delivery: "משלוח|משלוחים|שולחים|מגיעים|גם|יש",
};

/** @param {string} s */
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether the page still holds the value she accepted: she may have changed it since.
 * @param {{ key: string, value: any }} row @param {any} profile */
function stillHeld(row, profile) {
  if (row.key !== "delivery") return same(row.key, profile?.[row.key] ?? null, row.value);
  const cities = (profile?.delivery_areas ?? []).map((/** @type {any} */ area) => area.city);
  return row.value.every((/** @type {string} */ city) => cities.includes(city));
}

/** Nothing but these words. @param {string} rest @param {string} words */
function onlyWords(rest, words) {
  const own = new RegExp(`(?<![א-ת])(?:ו|ש|ה|ב|ל|מ|וב|ול|שב|של){0,2}(?:${words})(?![א-ת])`, "g");
  return !/[א-תa-z]/i.test(rest.replace(own, " "));
}

/** The sentence without an accepted value, or null when the value is not in it.
 * @param {string} sentence @param {{ key: string, value: any }} row */
function withoutValue(sentence, row) {
  if (row.key === "phone") {
    const digits = String(row.value).replace(/\D/g, "").slice(-8);
    let found = false;
    const rest = sentence.replace(/\+?\d[\d\s-]{6,}\d/g, (number) => {
      if (!number.replace(/\D/g, "").endsWith(digits)) return number;
      found = true;
      return " ";
    });
    return found ? rest : null;
  }
  const values = (Array.isArray(row.value) ? row.value : [row.value]).map(String);
  const bare = values.reduce((text, value) => text.replace(new RegExp(escape(value), "gi"), " "), sentence);
  return bare === sentence ? null : bare;
}

/**
 * The one sentence that says a fact its field holds word for word, and nothing
 * else. Null when it says more, when a detail is not in the field, when two
 * sentences say it, or when nothing would be left of the text.
 * @param {string} text
 * @param {string} code a fact code, or the `key` of an accepted value
 * @param {{ profile: any, row?: { key: string, value: any } }} on the page now, and the accepted value
 */
export function movedSentence(text, code, { profile, row }) {
  const all = sentencesOf(text);
  if (all.length < 2) return null;
  /** @type {string[]} */
  let saying = [];
  let fits = false;
  if (row) {
    if (!AROUND[code] || !stillHeld(row, profile)) return null;
    saying = all.filter((s) => withoutValue(s, row) !== null);
    const rest = saying.length === 1 ? withoutValue(saying[0], row) ?? "" : "";
    // A second number is something the field does not hold.
    fits = !/\d/.test(rest) && onlyWords(rest, AROUND[code]);
  } else if (COMPARED[code]) {
    saying = all.filter((s) => saysAbout(code, s));
    const [only = ""] = saying;
    // A dash is a range («ראשון-חמישי»): more days than the two it names.
    fits = !/[-\u2013\u2014\u05BE]/.test(only) && (code === "year" || !/\d/.test(only)) && onlyWords(only, COMPARED[code].words) && COMPARED[code].held(only, profile);
  }
  if (saying.length !== 1 || !fits || leansOnIt(text, saying[0])) return null;
  return saying[0];
}

/** «משלוחים יוצאים בכל יום חמישי. לגוש עציון פעם בחודש.»: the next sentence
 * makes no sense without this one, so this one stays. A full stop and a new line
 * together end the subject; a new line alone can cut a sentence in two.
 * @param {string} text @param {string} sentence */
function leansOnIt(text, sentence) {
  const parts = splitSentences(text);
  const at = parts.findIndex((part, i) => i % 2 === 0 && part.trim() === sentence);
  if (/:\s*$/.test(parts[at - 2] ?? "")) return true;
  if (/[.!?]\s*\n/.test(parts[at + 1] ?? "")) return false;
  return /^\s*(?:[^א-ת\s]|[ולבמ][א-ת]{2}|(?:אבל|אך|גם|רק|לא|אין|או|חוץ|למעט|פרט|עד|החל|כולל|כל|בלי|ללא|אלא|אם|כש[א-ת]+)(?![א-ת]))/.test(parts[at + 2] ?? "");
}

/** The text without one sentence; every other character as written.
 * @param {string} text @param {string} sentence */
export function withoutSentence(text, sentence) {
  const parts = splitSentences(text);
  const at = parts.findIndex((part, i) => i % 2 === 0 && part.trim() === sentence);
  if (at === -1) return text;
  const before = parts.slice(0, at);
  const after = parts.slice(at + 2);
  // The line break it ended stays, unless it was a line of its own.
  const own = !before.length || before[before.length - 1].includes("\n");
  if (!own && (parts[at + 1] ?? "").includes("\n")) before[before.length - 1] = `${before[before.length - 1].trimEnd()}\n`;
  return [...before, ...after].join("").trim();
}
