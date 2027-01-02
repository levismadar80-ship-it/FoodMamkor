// @ts-check
// MEH-4821 (Sapir, 1/1/2027: a list's values, names and icons have one home).
// A value the server adds gets a name and an icon here, or this fails.
import { describe, expect, it } from "vitest";
import * as shared from "@/lib/choice-lists";
import * as owner from "@/lib/owner-choice-lists";
import he from "@/messages/he.json";
import en from "@/messages/en.json";

const LISTS = Object.entries({ ...shared, ...owner }).flatMap(([name, list]) => (typeof list === "function" ? [] : [/** @type {const} */ ([name, list])]));

/** @param {any} messages @param {string} key */
const words = (messages, key) => key.split(".").reduce((at, part) => at?.[part], messages);

describe("lib/choice-lists.js and lib/owner-choice-lists.js", () => {
  it("holds the lists", () => expect(LISTS.length).toBeGreaterThanOrEqual(10));

  it.each(LISTS)("%s: every value has an icon and a name in both languages", (_, list) => {
    expect(list.values.length).toBeGreaterThan(1);
    for (const value of list.values) {
      expect(list.icon(value), `icon of ${value}`).toBeTruthy();
      for (const messages of [he, en]) expect(words(messages, list.name(value)), list.name(value)).toMatch(/\S/);
    }
    const names = list.values.map((value) => words(he, list.name(value)));
    expect(new Set(names).size).toBe(names.length);
  });

  it("no two answers of one list look the same, but for Bit and PayBox", () => {
    for (const [name, list] of LISTS) {
      const shapes = list.values.map((value) => {
        const icon = /** @type {any} */ (list.icon(value));
        return Array.isArray(icon) ? icon.map((one) => one.type) : name === "ALLERGENS" ? icon : icon.type;
      });
      const same = shapes.length - new Set(shapes.map((shape) => (Array.isArray(shape) ? shape[0] : shape))).size;
      expect(same, name).toBe(name === "PAYMENT" ? 1 : 0);
    }
  });
});
