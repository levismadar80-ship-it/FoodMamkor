import { describe, expect, it } from "vitest";
import he from "../messages/he.json";
import en from "../messages/en.json";

// Sapir 31/12: a menu item, a title or a question says «עוזרי AI», not a list
// of assistants, which goes out of date with each one added. It was changed in
// one title on 26/12 and nothing looked for the others. One name as an example
// («עוזרי AI כמו ChatGPT») is fine, and so is the text under the title.
const NAMES = /ChatGPT|Claude|Gemini|Perplexity/g;
const HEADING = /(^|\.)(nav\.\w+|title|heading|label|q|\w+_(title|heading|q))$/;

// Shown to owners; their new words wait for Sapir. This list only shrinks.
const WAITING = [
  "business_features.items.orders_from_ai.label",
  "mcp_docs.sections.business.title",
  "orders_guide.faq_mcp_q",
];

const headings = (value, path = "") =>
  typeof value === "string"
    ? HEADING.test(path) ? [[path, value]] : []
    : Object.entries(value).flatMap(([key, inner]) => headings(inner, path ? `${path}.${key}` : key));
const listed = (messages) =>
  headings(messages).filter(([, text]) => new Set(text.match(NAMES)).size > 1).map(([path]) => path);

describe("a title does not list assistants by name", () => {
  it("finds one, and passes an example", () => {
    expect(listed({ nav: { a: "הופעה ב-Gemini וב-Claude", b: "עוזרי AI כמו ChatGPT" } })).toEqual(["nav.a"]);
  });
  it.each([["he", he], ["en", en]])("%s", (_, messages) => {
    expect(listed(messages).sort()).toEqual(WAITING);
  });
});
