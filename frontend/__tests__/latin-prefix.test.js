import { describe, expect, it } from "vitest";
import { hyphenBeforeLatin } from "@/lib/latin-prefix";

describe("hyphenBeforeLatin (MEH-4467)", () => {
  it.each([
    ["לכתוב לHill Bakery", "לכתוב ל-Hill Bakery"],
    ["הקוד לאיסוף הסל בHill Bakery: 1234", "הקוד לאיסוף הסל ב-Hill Bakery: 1234"],
    ["לכתוב למאפיית הגליל", "לכתוב למאפיית הגליל"],
    ["כבר ב-Hill Bakery", "כבר ב-Hill Bakery"],
    ["Message Hill Bakery", "Message Hill Bakery"],
    ["קפהCafe", "קפהCafe"],
    ["https://x.co/הabc", "https://x.co/הabc"],
  ])("%s", (from, to) => expect(hyphenBeforeLatin(from)).toBe(to));
});
