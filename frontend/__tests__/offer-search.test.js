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
