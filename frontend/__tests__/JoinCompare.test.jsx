/**
 * JoinCompare (MEH-4574): the «Instagram / WhatsApp vs a page here» block on /join.
 * Renders with the real he.json, so a missing key or a dropped row fails here.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import he from "../messages/he.json";

vi.mock("next-intl", () => ({
  useTranslations: (ns) => (key) => {
    const value = `${ns}.${key}`.split(".").reduce((node, part) => node?.[part], he);
    if (typeof value !== "string") throw new Error(`missing he.json key ${ns}.${key}`);
    return value;
  },
}));

import JoinCompare, { COMPARE_ROWS, SHORT_ROWS } from "@/components/join/JoinCompare";

describe("JoinCompare", () => {
  it("renders one row per comparison topic, each with both sides", () => {
    render(<JoinCompare />);
    const rows = screen.getAllByTestId("join-compare-row");
    expect(rows).toHaveLength(COMPARE_ROWS.length);
    COMPARE_ROWS.forEach((key, index) => {
      const row = within(rows[index]);
      expect(row.getByText(he.join.compare.rows[key].topic)).toBeTruthy();
      expect(row.getByText(he.join.compare.rows[key].social)).toBeTruthy();
      expect(row.getByText(he.join.compare.rows[key].page)).toBeTruthy();
    });
  });

  // Sapir 22/12 («לקצר ולאחד»): /join shows three rows; /join/tools all six.
  it("shows only the rows it is given, in their order", () => {
    render(<JoinCompare rows={SHORT_ROWS} />);
    const rows = screen.getAllByTestId("join-compare-row");
    expect(rows.map((r) => r.querySelector("p").textContent)).toEqual(SHORT_ROWS.map((k) => he.join.compare.rows[k].topic));
    expect(rows.length).toBeLessThan(COMPARE_ROWS.length);
  });

  it("ends by saying the page link goes in the Instagram bio", () => {
    render(<JoinCompare />);
    expect(screen.getByTestId("join-compare-note").textContent).toContain("בביו");
  });

  it("has no exclamation mark or banned brand words in its copy", () => {
    const text = JSON.stringify(he.join.compare);
    expect(text).not.toMatch(/!|יצרן|בלי עמלות|אוכל ביתי/);
  });
});
