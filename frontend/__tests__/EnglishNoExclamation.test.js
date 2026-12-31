/**
 * MEH-4821: the Hebrew texts carry no exclamation mark (Sapir's rule for every
 * text of the site), and 29 English ones still did. One list, both languages.
 */
import { describe, it, expect } from "vitest";
import he from "../messages/he.json";
import en from "../messages/en.json";

// The «Before» half of a guide: a text shown as what not to write.
const BAD_EXAMPLES = ["guides.business_story.body.s4.i0"];

const strings = (node, path = "") =>
  typeof node === "string" ? [[path, node]] : Object.entries(node).flatMap(([k, v]) => strings(v, path ? `${path}.${k}` : k));

describe("no exclamation marks in the site's texts", () => {
  it.each([["he", he], ["en", en]])("%s", (_name, messages) => {
    expect(strings(messages).filter(([key, text]) => text.includes("!") && !BAD_EXAMPLES.includes(key))).toEqual([]);
  });
});
