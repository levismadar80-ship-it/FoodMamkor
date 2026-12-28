/**
 * JoinCompare (MEH-4574): the «Instagram / WhatsApp vs a page here» block on /join.
 * Renders with the real he.json, so a missing key or a dropped row fails here.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import he from "../messages/he.json";

vi.mock("next-intl", async (importOriginal) => {
  const { createTranslator } = await importOriginal();
  return {
    useTranslations: (ns) => (key, values) => {
      const value = `${ns}.${key}`.split(".").reduce((node, part) => node?.[part], he);
      if (typeof value !== "string") throw new Error(`missing he.json key ${ns}.${key}`);
      return values ? createTranslator({ locale: "he", namespace: ns, messages: he })(key, values) : value;
    },
  };
});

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
    SHORT_ROWS.forEach((k, i) => expect(within(rows[i]).getByText(he.join.compare.rows[k].topic)).toBeInTheDocument());
    expect(rows.length).toBeLessThan(COMPARE_ROWS.length);
  });

  // MEH-4024 (Sapir 23/12, from the mockup): on /join/tools three rows are in
  // view, the rest open with a tap, and nothing is dropped.
  it("full list: three rows in view, the others in one closed row that counts them", () => {
    render(<JoinCompare />);
    const more = screen.getByTestId("join-compare-more");
    expect(more).not.toHaveAttribute("open");
    expect(within(more).getByText("עוד 3 הבדלים")).toBeInTheDocument();
    expect(within(more).getAllByTestId("join-compare-row")).toHaveLength(3);
  });

  it("three rows or fewer: no closed row", () => {
    render(<JoinCompare rows={COMPARE_ROWS.slice(0, 3)} />);
    expect(screen.getAllByTestId("join-compare-row")).toHaveLength(3);
    expect(screen.queryByTestId("join-compare-more")).toBeNull();
  });

  it.each([
    [4, "עוד הבדל אחד"],
    [5, "עוד שני הבדלים"],
  ])("with %i rows the closed row says %s", (count, label) => {
    render(<JoinCompare rows={COMPARE_ROWS.slice(0, count)} />);
    expect(screen.getByText(label)).toBeInTheDocument();
    expect(screen.getAllByTestId("join-compare-row")).toHaveLength(count);
  });

  it("embedded: keeps the heading and the note, all its rows in view, no second question", () => {
    render(<JoinCompare rows={SHORT_ROWS} embedded />);
    expect(screen.getByText(he.join.compare.heading)).toBeInTheDocument();
    expect(screen.getByText(he.join.compare.note)).toBeInTheDocument();
    expect(screen.queryByTestId("join-compare-more")).toBeNull();
    expect(screen.queryByText(he.join.compare.eyebrow)).toBeNull();
    expect(screen.queryByRole("heading")).toBeNull();
  });

  it("ends by saying nobody has to choose: the shop link is added to what they do today", () => {
    render(<JoinCompare />);
    expect(screen.getByTestId("join-compare-note").textContent).toContain("לא צריך לבחור");
  });

  it("has no exclamation mark or banned brand words in its copy", () => {
    const text = JSON.stringify(he.join.compare);
    expect(text).not.toMatch(/!|יצרן|בלי עמלות|אוכל ביתי/);
  });
});
