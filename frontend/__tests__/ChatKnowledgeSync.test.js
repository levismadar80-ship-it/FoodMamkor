// The assistant's list of business tools is generated from the registry
// (lib/chat-knowledge.js). This fails when the committed copy the backend
// reads is stale, so a new tool cannot ship without reaching the assistant.
import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

vi.mock("@/lib/api", () => ({ default: {} }));

import he from "../messages/he.json";
import { comparisonRows } from "../lib/pricing";
import { buildChatBusinessFeatures, buildChatGuides, buildChatPrices, withoutMarks } from "../lib/chat-knowledge";
import { dashboardGuideRows } from "../lib/owner-guides";

const FILE = path.resolve(__dirname, "../../backend/app/data/chat_business_features.json");

describe("chat business-features knowledge", () => {
  it("backend copy equals what the registry and he.json produce", () => {
    const expected = JSON.stringify(buildChatBusinessFeatures(he), null, 2) + "\n";
    if (process.env.WRITE_CHAT_KNOWLEDGE) fs.writeFileSync(FILE, expected);
    expect(fs.readFileSync(FILE, "utf8")).toBe(expected);
  });

  it("carries every live tool, each with a label", () => {
    const out = buildChatBusinessFeatures(he);
    const ids = out.groups.flatMap((g) => g.items.map((i) => i.id));
    expect(ids.length).toBeGreaterThan(40);
    expect(ids).toContain("product_orders");
    for (const g of out.groups) for (const i of g.items) expect(i.label.length).toBeGreaterThan(3);
  });
});

describe("the guides the dashboard assistant reads", () => {
  const GUIDES = path.resolve(__dirname, "../../backend/app/data/chat_guides.json");
  const { guides } = buildChatGuides(he);

  it("backend copy equals the guides' own text", () => {
    const expected = JSON.stringify({ guides }, null, 2) + "\n";
    if (process.env.WRITE_CHAT_KNOWLEDGE) fs.writeFileSync(GUIDES, expected);
    expect(fs.readFileSync(GUIDES, "utf8")).toBe(expected);
  });

  it("keeps the answer whose number is written as a plural (MEH-4821)", () => {
    const orders = guides.find((g) => g.key === "orders");
    expect(orders?.text).toMatch(/לקוח לא הגיע\. מה עושים\?\n.*לא הגיע פעמיים בתוך 90 יום/);
  });

  it("leaves out only the sentence whose value is missing, plain or plural (MEH-4821)", () => {
    const messages = structuredClone(he);
    Object.assign(messages.orders_guide, {
      probe_plain: "בדיקת-חסר {nobodyGives} כאן",
      probe_plural: "בדיקת-חסר {nobodyGives, plural, one {פעם} other {# פעמים}} כאן",
      probe_whole: "המשפט הזה שלם",
    });
    const text = buildChatGuides(messages).guides.find((g) => g.key === "orders")?.text;
    expect(text).not.toContain("בדיקת-חסר");
    expect(text).toContain("המשפט הזה שלם");
    expect(text).toMatch(/לא הגיע פעמיים בתוך 90 יום/);
  });

  it("holds every guide of the dashboard, at its own address, with text and no page codes", () => {
    const byKey = new Map(guides.map((g) => [g.key, g]));
    for (const row of dashboardGuideRows()) expect(byKey.get(row.key)?.path, row.key).toBe(row.href);
    for (const g of guides) {
      expect(g.title.length, g.key).toBeGreaterThan(5);
      expect(g.text.length, g.key).toBeGreaterThan(500);
      expect(g.text, g.key).not.toMatch(/[{}<>]|\*\*/);
      expect(g.text.length, g.key).toBeLessThan(12_000); // owner_assistant_tools RESULT_MAX
    }
  });

  it("leaves no mark when taking one out joins another", () => {
    expect(withoutMarks("א <<b>b>ב</b> **ג***<b>*")).toBe("א ב ג");
  });

  it("keeps the numbers the orders guide states", () => {
    expect(guides.find((g) => g.key === "orders")?.text).toMatch(/אחרי \d+ שעות תקבלו תזכורת/);
  });
});

describe("the price page's sentences the assistant answers from", () => {
  const PRICES = path.resolve(__dirname, "../../backend/app/data/chat_prices.json");
  const { lines } = buildChatPrices(he);
  const at = (key) => lines.find((l) => l.key === key);

  it("backend copy equals the page's own words", () => {
    const expected = JSON.stringify({ lines }, null, 2) + "\n";
    if (process.env.WRITE_CHAT_KNOWLEDGE) fs.writeFileSync(PRICES, expected);
    expect(fs.readFileSync(PRICES, "utf8")).toBe(expected);
  });

  it("types no price: every amount is a name the backend fills in", () => {
    for (const l of lines) expect(`${l.text} ${l.with_bags ?? ""}`, l.key).not.toMatch(/\d *[%₪]/);
  });

  it("leaves the worked examples out and keeps the rule beside them", () => {
    expect(at("step2_body").text).toMatch(/בלי דמי מנוי\./);
    expect(JSON.stringify(lines)).not.toMatch(/למשל|monthAbove|bigMonth|breakEven/);
  });

  it("says every row of the comparison table, both ways to pay", () => {
    for (const { label, plain, sub } of comparisonRows(true)) {
      const copy = he.pricing.page;
      for (const key of [label, plain, sub]) expect(at(label)?.text, label).toContain(copy[key]);
    }
    expect(at("table_bag").flag).toBe("rescue_bags");
  });

  it("names a surprise bag only in the words for open bags", () => {
    const always = lines.filter((l) => !l.flag);
    expect(always.length).toBeGreaterThan(5);
    for (const l of always) expect(l.text, l.key).not.toMatch(/סלי? הפתעה/);
    expect(at("unpaid_body").with_bags).toMatch(/סל הפתעה/);
  });
});
