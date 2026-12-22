import { expect, it } from "vitest";
import { groupBuySearchFields, offersMatching, rescueSearchFields } from "@/lib/offer-search";

it("matches Hebrew with punctuation or marks across fields but only on loaded rows", () => {
  const rows = [{ title: "קֶמַח כוסמין", city: "זכרון יעקב" }, { title: "שמן זית", city: "זכרון יעקב" }];
  expect(offersMatching(rows, "יעקב—קמח", groupBuySearchFields)).toEqual([rows[0]]);
  expect(offersMatching(rows, "קמח חיפה", groupBuySearchFields)).toEqual([]);
  expect(offersMatching(rows, " ", groupBuySearchFields)).toBe(rows);
});
it("finds surprise bags by typical item and public business metadata", () => {
  const rows = [{ typical_items: ["BREAD", "לחמים"], producer: { name: "מאפיית השדה", location_city: "חיפה" } }];
  expect(offersMatching(rows, "bread חיפה", rescueSearchFields)).toEqual(rows);
  expect(offersMatching(rows, "mafia", rescueSearchFields)).toEqual([]);
});

it("ships the page-specific labels in both locales' root chrome messages", async () => {
  const { rootClientMessages } = await import("@/lib/client-messages");
  for (const source of [(await import("../messages/he.json")).default, (await import("../messages/en.json")).default]) {
    const scope = rootClientMessages(source).search.offer_scope;
    expect(scope.groups_label.length).toBeGreaterThan(0);
    expect(scope.bags_label.length).toBeGreaterThan(0);
  }
});

it("a word is found in its other forms, by the server's own list", async () => {
  // The same fixture checks the Python side (tests/test_hebrew_variants_parity.py).
  const { default: cases } = await import("./fixtures/hebrew-variants.json");
  const { wordForms } = await import("@/lib/hebrew-search");
  expect(Object.keys(cases).length).toBeGreaterThan(3);
  for (const [word, forms] of Object.entries(cases)) expect([...wordForms(word)].sort(), word).toEqual([...forms].sort());
});
