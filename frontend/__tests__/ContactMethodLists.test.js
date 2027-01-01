// MEH-4821: one list of contact channels (backend/app/constants.py
// CONTACT_METHODS), and every table that is keyed by it has a row for each.
// A channel added to the list alone used to pass: "reservation" had no field in
// the page filler and no words on its review screen.
import { describe, expect, it } from "vitest";
import { CONTACT_METHODS } from "@/lib/contact-method";
import { METHOD_CHANNEL } from "@/lib/page-fill";
import en from "@/messages/en.json";
import he from "@/messages/he.json";

const KEYS = CONTACT_METHODS.map(({ key }) => key);

/** @type {[string, Record<string, string>][]} */
const TABLES = [
  ["lib/page-fill.js METHOD_CHANNEL", METHOD_CHANNEL],
  ["he page_fill.methods", he.page_fill.methods],
  ["en page_fill.methods", en.page_fill.methods],
  ["he contact_card.aria", he.producer.detail.contact_card.aria],
  ["he contact_card.single", he.producer.detail.contact_card.single],
];

describe("every contact channel is known everywhere", () => {
  it.each(TABLES)("%s", (_name, table) => {
    expect(KEYS.filter((key) => !table[key])).toEqual([]);
  });

  it("the order form has one name", () => {
    const { aria, single } = he.producer.detail.contact_card;
    expect([single.external_order, he.page_fill.methods.external_order]).toEqual([aria.external_order, `ב${aria.external_order}`]);
  });

  it("the first-order offer reads the same in the owner's list and on the page", () => {
    expect(he.producer.offer.types.first_order).toBe(he.producer.offer.text.first_order);
  });
});
