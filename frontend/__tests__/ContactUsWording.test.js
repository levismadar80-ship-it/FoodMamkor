// MEH-4821: one wording for reaching us, «כתבו לנו», and one link that says it
// (components/ContactUsLink.jsx). The site asked in six ways.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";

import he from "../messages/he.json";
import en from "../messages/en.json";

const WORDS = { he: "כתבו לנו", en: "Contact us" };
const OTHER = {
  he: /(?<!\p{L})(?:צרו (?:איתנו )?קשר(?! עם)|צור קשר)|דברו איתנו|(?:פנו|לפנות) אלינו|לכתוב לנו/u,
  en: /\b(?:write|talk|speak|reach out) to us\b|\bget in touch with us\b/i,
};
/** The dashboard opens its own window (ContactUsButton.jsx), the admin is ours, and legal text keeps its words. */
const NOT_PUBLIC = /^(?:dashboard|admin|owner_assistant|privacy|terms|terms_business)\./;
/** Not an invitation that a link can carry. @type {Record<string, string>} */
const ANOTHER_THING = {
  "group_buys.delivery.arranged": "the reader contacts the business",
  "reviews.contact_first_toast": "the reader contacts the business",
  "pricing.page.dispute_body": "the days an owner has to write, a term of the price list",
  "pricing.page.coming_disputeDays": "the name of that term",
  "pricing.page.counted_body": "the price list's terms",
  "pricing.page.counted_body_no_rescue": "the price list's terms",
  "guides.article.help_link": "names the channel: WhatsApp",
};

/** @param {any} node @param {string} [path] @returns {[string, string][]} */
const strings = (node, path = "") =>
  typeof node === "string" ? [[path, node]] : Object.entries(node).flatMap(([k, v]) => strings(v, path ? `${path}.${k}` : k));

/** @param {"he" | "en"} locale @param {any} messages */
const otherWords = (locale, messages) =>
  strings(messages).filter(([key, text]) => !NOT_PUBLIC.test(key) && OTHER[locale].test(text)).map(([key]) => key);

/** A link that writes the contact page's address itself. */
const OWN_LINK = /[hH]ref[=:]\s*\{?\s*["'`]\/contact["'`?]/;
// The dashboard's own pages, and the contact window's row for the form.
const DASHBOARD = /producer\/dashboard\/|components\/(?:dashboard|producer)\/|DashboardFooter|SupportContactSheet/;
const sources = ["app", "components", "lib"].flatMap((dir) =>
  readdirSync(path.join(process.cwd(), dir), { recursive: true }).map((f) => `${dir}/${String(f).split(path.sep).join("/")}`))
  .filter((f) => /\.jsx?$/.test(f) && !DASHBOARD.test(f));

describe("one wording for reaching us", () => {
  it("only ContactUsLink and contactPageHref know the address", () => {
    expect(OWN_LINK.test('<Link href="/contact?topic=order">')).toBe(true);
    expect(OWN_LINK.test('{ href: "/contact", label }')).toBe(true);
    expect(sources.length).toBeGreaterThan(300);
    expect(sources.filter((f) => OWN_LINK.test(readFileSync(path.join(process.cwd(), f), "utf8"))), "use components/ContactUsLink.jsx").toEqual([]);
  });

  it("control: the old wordings are found, a business's are not", () => {
    for (const text of ["צרו קשר", "צרו איתנו קשר", "דברו איתנו", "אפשר לכתוב לנו"]) expect(otherWords("he", { a: text })).toEqual(["a"]);
    for (const text of [WORDS.he, "לתיאום ההזמנה צרו קשר עם {name}"]) expect(otherWords("he", { a: text })).toEqual([]);
  });

  it.each(/** @type {const} */ ([["he", he], ["en", en]]))("%s: no public text asks in other words", (locale, messages) => {
    expect(otherWords(locale, messages).filter((key) => !(key in ANOTHER_THING))).toEqual([]);
  });

  it("every exception still stands", () => {
    const seen = new Set([...otherWords("he", he), ...otherWords("en", en)]);
    expect(Object.keys(ANOTHER_THING).filter((key) => !seen.has(key))).toEqual([]);
  });

  it("the link's own text (the page's heading too), the page's title and its name in the chat agree", () => {
    for (const [words, m] of /** @type {[string, any][]} */ ([[WORDS.he, he], [WORDS.en, en]])) {
      expect([m.nav.footer.contact, m.seo.contact.title, m.chat.pages.contact]).toEqual([words, words, words]);
    }
  });

  it("a sentence links the same words in both languages", () => {
    const english = new Map(strings(en));
    const linked = strings(he).filter(([key, text]) => !NOT_PUBLIC.test(key) && text.includes(`>${WORDS.he}</`));
    expect(linked.length).toBeGreaterThan(10);
    expect(linked.filter(([key]) => !/>contact us<\//i.test(english.get(key) ?? "")).map(([key]) => key)).toEqual([]);
  });
});
