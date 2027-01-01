/**
 * Module:   HeadingNoFinalPeriod
 * Purpose:  A heading is not a sentence that ends: one sentence in a title key
 *           carries no final period (Sapir, screen review 1/1/2027: eight
 *           headings on the site had one).
 * Does NOT: judge a title of two sentences ("X. Y."), a question, or the admin
 *           screens, where many `*_title` keys are hover explanations.
 * History:  MEH-4821 (creation).
 */
import { describe, expect, it } from "vitest";
import en from "@/messages/en.json";
import he from "@/messages/he.json";

/** The key's last part is h1, heading or title, or ends with it, with at most one word after.
 * @param {string} key */
const isTitleKey = (key) => key.split(/[._]/).slice(-2).some((word) => ["h1", "heading", "title"].includes(word));
// Keys called `title` whose text is an explanation, not a heading.
const NOT_A_HEADING = new Set(["recipes.form.help.title"]);

/** @param {object} node @param {string} [path] @returns {[string, string][]} */
function strings(node, path = "") {
  return Object.entries(node).flatMap(([key, value]) =>
    typeof value === "string" ? [[path + key, value]] : strings(value, `${path}${key}.`),
  );
}

/** @param {string} text */
const isOneSentenceWithPeriod = (text) => text.trim().search(/[.?!]/) === text.trim().length - 1 && text.trim().endsWith(".");

/** @param {object} messages */
const wrong = (messages) =>
  strings(messages)
    .filter(([key, text]) => isTitleKey(key) && !key.startsWith("admin.") && !NOT_A_HEADING.has(key) && isOneSentenceWithPeriod(text))
    .map(([key, text]) => `${key}: ${text}`);

describe("headings carry no final period", () => {
  it.each([["he", he], ["en", en]])("%s.json", (_locale, messages) => {
    expect(wrong(messages)).toEqual([]);
  });

  it("finds a heading that has one, and leaves two sentences alone", () => {
    expect(wrong({ page: { h1: "איך אנחנו מאשרות.", sent_title: "נשלח.", heading: "חנות. משלכם.", body: "טקסט." } })).toEqual([
      "page.h1: איך אנחנו מאשרות.",
      "page.sent_title: נשלח.",
    ]);
  });
});
