// MEH-3462: one way to write the same Hebrew string. he.json had «בטעינה...»
// 13 times and «בטעינה…» once, «נשמר» 12 times and «נשמר.» once, «ט"ו בשבט»
// beside «ט״ו בשבט». Each copy was right on its own; together the site read
// as written by several hands. Rules (Sapir 19/11): the single «…» character,
// no trailing «.» / «!» on a string that elsewhere has none, gershayim «״».
import { describe, it, expect } from "vitest";
import he from "../messages/he.json";
import en from "../messages/en.json";

const flat = (o, p = "") =>
  Object.entries(o).flatMap(([k, v]) =>
    v && typeof v === "object" ? flat(v, p ? `${p}.${k}` : k) : [[p ? `${p}.${k}` : k, v]],
  );

// Two spellings that differ only in this punctuation are the same string.
export const normalize = (s) =>
  s
    .replace(/\.\.\./g, "…")
    // An acronym mark between two Hebrew letters — ASCII ", curly quotes, or a
    // geresh where gershayim belongs (ט׳ו) — all read as the one gershayim.
    .replace(/(?<=[א-ת])["“”׳](?=[א-ת])/g, "״")
    .replace(/[.!]+(\s*✓)?$/, "$1");

// Same words, different jobs: a field's placeholder vs its error, a page
// subtitle vs an SEO description (full sentences end in «.» there).
const DIFFERENT_ROLES = [
  ["registration.signup.session_placeholder", "registration.signup.session_required"],
  ["events.list.subtitle_experiences", "seo.experiences.og_description"],
  // A heading, and the same words as a sentence with a link after it.
  ["auth.register.producer.identity_check.phone_line", "auth.register.producer.identity_check.title"],
  // An order's label, and a sentence under a monthly billing summary (MEH-3180).
  ["dashboard.producer.billing.statements.status.paid", "dashboard.producer.orders.paid.paid", "rescue.dashboard.paid"],
  ["dashboard.producer.billing.statements.status.unpaid", "dashboard.producer.orders.calendar.stat_to_collect"],
  // A toast in the dashboard, and the notice line on the group's page, a full sentence with a link after it.
  ["group_buys.dashboard.actions.toast_cancelled", "group_buys.detail.cancelled"],
  // A card's state tag, and the sentence under «הגענו ליעד» on the group's page (MEH-4467).
  ["group_buys.card.joins_closed", "group_buys.detail.funded_subtitle_closed"],
  // A name alone (a signature, a contact), and the end of a sentence in the legal
  // pages, where the lines beside it end in «.» too (MEH-4467).
  ["about.signature.name", "accessibility.sections.contact.coordinator_value",
    "privacy.sections.operator.operator_value", "terms.sections.operator.operator_value"],
  // «where» line of a row on /help/cancel, a fragment like the rows beside it; a full sentence on the workshop page
  ["experiences.detail.cancel_on_site", "help.cancel.registration_where"],
];

const entries = flat(he).filter(([, v]) => typeof v === "string");
const enEntries = flat(en).filter(([, v]) => typeof v === "string");

// MEH-3627: an acronym's gershayim sits before its last letter (ק״ג, מע״מ,
// ארה״ב). A quote followed by a whole word is a real quotation (ה"בעלים",
// ו"מאחורי העסק") and stays. So is the field called "מ-" (MEH-4467).
const ASCII_ACRONYM = /(?<=[א-ת])["“”](?=[א-ת](?![א-ת]|-"))/;
const isUrl = (v) => /^https?:/.test(v);

function variantGroups(rows) {
  const groups = new Map();
  for (const [key, value] of rows) {
    const n = normalize(value);
    if (!groups.has(n)) groups.set(n, new Map());
    const spellings = groups.get(n);
    spellings.set(value, [...(spellings.get(value) ?? []), key]);
  }
  const allowed = new Set(DIFFERENT_ROLES.map((pair) => [...pair].sort().join("|")));
  return [...groups.values()]
    .filter((spellings) => spellings.size > 1)
    .filter((spellings) => !allowed.has([...spellings.values()].flat().sort().join("|")));
}

describe("MEH-3462: one spelling per Hebrew string", () => {
  it("control: the check groups the shapes it was written for", () => {
    const rows = [
      ["a", "בטעינה..."], ["b", "בטעינה…"],
      ["c", "נשמר"], ["d", "נשמר."],
      ["e", "הועתק ✓"], ["f", "הועתק! ✓"],
      ["g", 'ט"ו בשבט'], ["h", "ט״ו בשבט"], ["g2", "ט׳ו בשבט"],
      ["i", "בבדיקה"], ["j", "בבדיקה…"], // a status and a loading line: different words
    ];
    expect(variantGroups(rows)).toHaveLength(4);
    expect(normalize("ט׳ו בשבט")).toBe(normalize('ט"ו בשבט')); // geresh-for-gershayim merges
    expect(variantGroups(entries.slice(0, 0))).toEqual([]);
    expect(entries.length).toBeGreaterThan(1000); // the file really loaded
  });

  it("no he.json value uses three dots for an ellipsis", () => {
    const dots = entries.filter(([, v]) => v.includes("...") && !/^https?:/.test(v)).map(([k]) => k);
    expect(dots, "use the single \"…\" character").toEqual([]);
  });

  it("no string is spelled two ways", () => {
    const report = variantGroups(entries).map((s) => Object.fromEntries(s));
    expect(report, "pick one spelling; a different job goes in DIFFERENT_ROLES").toEqual([]);
  });

  it("every DIFFERENT_ROLES key still exists", () => {
    const keys = new Set(entries.map(([k]) => k));
    expect(DIFFERENT_ROLES.flat().filter((k) => !keys.has(k))).toEqual([]);
  });

  it("MEH-3465 control: the acronym check tells an acronym from a quotation", () => {
    expect(ASCII_ACRONYM.test('ק"ג')).toBe(true);
    expect(ASCII_ACRONYM.test('כולל מע"מ, אם')).toBe(true);
    expect(ASCII_ACRONYM.test('ה"בעלים בעבודה"')).toBe(false);
    expect(ASCII_ACRONYM.test("ק״ג")).toBe(false);
    expect(enEntries.length).toBeGreaterThan(1000); // en.json really loaded
  });

  it("MEH-3465: no he.json acronym uses an ASCII quote for gershayim", () => {
    const bad = entries.filter(([, v]) => ASCII_ACRONYM.test(v)).map(([k]) => k);
    expect(bad, "write ״ (gershayim), as in ק״ג").toEqual([]);
  });

  it("MEH-3465: no en.json value uses three dots for an ellipsis", () => {
    const dots = enEntries.filter(([, v]) => v.includes("...") && !isUrl(v)).map(([k]) => k);
    expect(dots, "use the single \"…\" character, as he.json does").toEqual([]);
  });
});

// MEH-4467 (Sapir 26/12: «עדיף לכתוב חיפוש בבית העסק?»). On the screens a
// customer chooses a business on, the listing is always «בית עסק»; «עסק»
// alone stood beside it in the same list. Not here: words to an owner («העסק
// שלכם», «יש לכם עסק?»), «ימי עסקים», and longer articles (docs/COPY_STYLE.md §2).
const CUSTOMER_AREAS = [
  "badges.", "chat.business.", "contact_cta.", "filter_axes.", "filters.", "holidays.",
  "home.producers.", "map.", "producer.card.badges.", "producers.", "report.",
];
const OTHER_WORDS = new Set([
  "badges.reservist_owned.label", // the badge's own name, on the card and in the filter
  "map.filter.delivery_context_banner", // «בתי עסק» opens the same line
  "producers.catalog_empty.add_cta", // to an owner: «הוסיפו את העסק שלכם»
]);
const BARE_BUSINESS = /(?<!בית )(?<!בתי )(?<!בעלי )(?<!ימי )(?<!יום )(?<![א-ת])(?:[ושבלמכה]{0,3})עסק(?:ים)?(?![א-ת])/;

describe("MEH-4467: a customer reads «בית עסק» everywhere", () => {
  const inArea = entries.filter(([k]) => CUSTOMER_AREAS.some((a) => k.startsWith(a)));

  it("control: «עסק» alone is caught, «בית עסק» in every form is not", () => {
    for (const bad of ["חיפוש בעסק", "לא נמצאו עסקים", "לאתר של העסק", "לעסק יש מוצרים"]) expect(BARE_BUSINESS.test(bad), bad).toBe(true);
    for (const good of ["חיפוש בבית העסק", "כל בתי העסק", "בית עסק מאומת", "תוך 3 ימי עסקים", "בעלי העסק"]) expect(BARE_BUSINESS.test(good), good).toBe(false);
    for (const area of CUSTOMER_AREAS) expect(inArea.some(([k]) => k.startsWith(area)), area).toBe(true);
  });

  it("no customer text says «עסק» alone", () => {
    const bad = inArea.filter(([k, v]) => !OTHER_WORDS.has(k) && BARE_BUSINESS.test(v)).map(([k, v]) => `${k}: ${v}`);
    expect(bad, "write \"בית עסק\" / \"בית העסק\"").toEqual([]);
  });

  it("every exception still needs to be one", () => {
    const values = new Map(entries);
    expect([...OTHER_WORDS].filter((k) => !BARE_BUSINESS.test(values.get(k) ?? ""))).toEqual([]);
  });
});

// MEH-4467: a list that failed to load said so in 55 ways («טעינת הרשימה נכשלה»,
// «הסיכומים לא נטענו», with «נסו שוב» in the line and again on the button). One
// sentence now, and the retry is on the button (docs/COPY_STYLE.md §7).
const LOAD_FAILED = /טעינת [^.]*נכשלה|לא נטע(?:ן|נה|נו)|לא (?:הצליח[הו]?|ניתן) (?:להיטען|לטעון)|הצלחנו לטעון/;
const LOAD_SENTENCE = /^לא הצלחנו לטעון את [^.,]+\.$/;
const LOAD_FAILED_EN = /(?:could ?n[o'’]t|unable to|failed to|can['’]t|did(?:n['’]t| not)) load/i;
const LOAD_SENTENCE_EN = /^We couldn't load [^.,]+\.$/;
// They say more than «it did not load»: what cannot be done now, or what to do instead.
const LOAD_OTHER_JOB = new Set([
  "admin.producers.review.approve_confirm.message_unavailable",
  "admin.producers.table.photo_preview.broken", // one broken photo
  "dashboard.producer.load_error.title", // a heading: no full stop
  "errors.boundary.message", // the whole page, also written in app/global-error.js
  "map.homepage_mini.pre_launch_hint",
  "my_orders.partial_error", // some of the orders did load
  "settings.security.danger_zone.business_load_failed",
]);
// Not «a list failed to load»: how the legal text describes other services.
const isLegal = (k) => /^(?:privacy|terms|accessibility)\./.test(k);

describe("MEH-4467: one sentence for a list that did not load", () => {
  it("control: the old forms are caught", () => {
    for (const old of ["טעינת הרשימה נכשלה.", "הסיכומים לא נטענו.", "לא הצלחנו לטעון את ההזמנות. נסו שוב."]) {
      expect(LOAD_FAILED.test(old) && !LOAD_SENTENCE.test(old), old).toBe(true);
    }
    for (const old of ["Couldn't load the checklist.", "Failed to load requests"]) {
      expect(LOAD_FAILED_EN.test(old) && !LOAD_SENTENCE_EN.test(old), old).toBe(true);
    }
  });

  it.each([["he", entries, LOAD_FAILED, LOAD_SENTENCE], ["en", enEntries, LOAD_FAILED_EN, LOAD_SENTENCE_EN]])("%s.json", (_l, rows, failed, sentence) => {
    const bad = rows.filter(([k, v]) => !isLegal(k) && !LOAD_OTHER_JOB.has(k) && failed.test(v) && !sentence.test(v)).map(([k, v]) => `${k}: ${v}`);
    expect(bad, "write \"לא הצלחנו לטעון את …\" / \"We couldn't load …\", and put the retry on the button").toEqual([]);
  });

  it("every exception still exists", () => {
    const keys = new Set(entries.map(([k]) => k));
    expect([...LOAD_OTHER_JOB].filter((k) => !keys.has(k))).toEqual([]);
  });
});
