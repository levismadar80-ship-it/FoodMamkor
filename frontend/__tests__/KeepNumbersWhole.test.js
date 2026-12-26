import { render } from "@testing-library/react";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import EventEntryRow from "@/components/EventEntryRow";
import { keepNumbersWhole } from "@/lib/keep-numbers-whole";

vi.mock("next-intl", () => ({ useLocale: () => "he", useTranslations: () => (/** @type {string} */ key) => key }));
vi.mock("@/components/SaveButton", () => ({ default: () => null }));

// A clamped Hebrew line drew «ל-18:30» as «ל-8:30…» (24/12/2026). jsdom has no
// line layout, so this holds that each number is one box in the DOM.
const boxes = (container) =>
  Array.from(container.querySelectorAll("span.inline-block"), (el) => el.textContent);

describe("keepNumbersWhole", () => {
  it("boxes times, ranges, dates, prices and phones, and keeps the words", () => {
    const text = "בין 16:30-18:30, ב-24.12, ‏1,200 ₪, 20% הנחה, 052-123-4567";
    const { container } = render(createElement("p", null, keepNumbersWhole(text)));
    expect(container.textContent).toBe(text);
    expect(boxes(container)).toEqual(["16:30-18:30,", "ב-24.12,", "‏1,200", "20%", "052-123-4567"]);
  });

  it("keeps a sign and Latin words in the same box as their number", () => {
    const text = "מ-₪50 ויין Cabernet 2021 יבש, ויטמין B12";
    const { container } = render(createElement("p", null, keepNumbersWhole(text)));
    expect(container.textContent).toBe(text);
    expect(boxes(container)).toEqual(["מ-₪50", "Cabernet 2021", "B12"]);
  });

  it("boxes no words in a long Latin run with no number, and one box for a code next to a time", () => {
    const text = "יין Old Vine Reserve Red Blend, ויטמין B12 18:30 בלבד";
    const { container } = render(createElement("p", null, keepNumbersWhole(text)));
    expect(container.textContent).toBe(text);
    expect(boxes(container)).toEqual(["B12 18:30"]); // one left-to-right run
  });

  it("leaves text with no Hebrew alone", () => {
    expect(keepNumbersWhole("Open until 18:30")).toBe("Open until 18:30");
  });

  it("returns text with no number as it is", () => {
    expect(keepNumbersWhole("שוק בנחלים")).toBe("שוק בנחלים");
    expect(keepNumbersWhole(null)).toBe(null);
  });

  it("the event row boxes the time in its shortened description", () => {
    const entry = { kind: "event", id: "1", href: "/events/1", title: "שוק", date: "2026-12-24", description: "כל יום חמישי עד 18:30." };
    const { container } = render(createElement(EventEntryRow, { entry, freeLabel: "חינם", t: (k) => k }));
    expect(boxes(container)).toContain("18:30.");
  });
});
