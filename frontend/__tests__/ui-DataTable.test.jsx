// @ts-check
// Refs MEH-4467 — the admin tables had four head colours, two head text sizes
// and four cell spacings, because each page styled its own <table>. One owner
// now holds the look; these tests hold what a page can and cannot change in it.
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import DataTable from "@/components/ui/DataTable";

const rows = (/** @type {string[]} */ names) => (
  <tbody>
    {names.map((n) => (
      <tr key={n}><td>{n}</td><td data-label="עיר">חיפה</td></tr>
    ))}
  </tbody>
);

/** @param {boolean} [framed] the class list of the box around the table */
const box = (framed) => DataTable({ columns: ["שם"], children: rows([]), framed }).props.className;

describe("ui/DataTable", () => {
  it("names its columns for a screen reader, in order, and leaves out a column that is off", () => {
    const showActions = false;
    render(<DataTable columns={["שם", "עיר", showActions && "פעולות"]}>{rows(["א"])}</DataTable>);
    const heads = screen.getAllByRole("columnheader");
    expect(heads.map((h) => h.textContent)).toEqual(["שם", "עיר"]);
    for (const h of heads) expect(h).toHaveAttribute("scope", "col");
  });

  it("draws 0, 1 and many rows under the same head", () => {
    for (const names of [[], ["א"], ["א", "ב", "ג"]]) {
      const { unmount } = render(<DataTable columns={["שם", "עיר"]}>{rows(names)}</DataTable>);
      expect(screen.getAllByRole("row")).toHaveLength(names.length + 1);
      expect(screen.getAllByRole("columnheader")).toHaveLength(2);
      unmount();
    }
  });

  it("scrolls instead of clipping, with a box of its own unless it already sits in one", () => {
    expect(box()).toMatch(/overflow-x-auto.*bg-surface/);
    expect(box()).toMatch(/\bborder\b/);
    expect(box(false)).toContain("overflow-x-auto");
    expect(box(false)).not.toMatch(/\bborder\b/);
  });

  it("two lines per row on a phone only when asked", () => {
    const { rerender } = render(<DataTable columns={["שם"]}>{rows([])}</DataTable>);
    expect(screen.getByRole("table")).not.toHaveClass("table-stack--compact");
    rerender(<DataTable compact columns={["שם"]}>{rows([])}</DataTable>);
    expect(screen.getByRole("table")).toHaveClass("table-stack--compact");
  });
});
