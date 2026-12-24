// @ts-check
// Refs MEH-4467 — the admin tables had four head colours, two head text sizes
// and four cell spacings, because each page styled its own <table>. One owner
// now holds the look; these tests hold what a page can and cannot change in it.
import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import DataTable from "@/components/ui/DataTable";

const rows = (/** @type {string[]} */ names) => (
  <tbody>
    {names.map((n) => (
      <tr key={n}><td>{n}</td><td data-label="עיר">חיפה</td></tr>
    ))}
  </tbody>
);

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
      const { container, unmount } = render(<DataTable columns={["שם", "עיר"]}>{rows(names)}</DataTable>);
      const body = /** @type {HTMLElement} */ (container.querySelector("tbody"));
      expect(within(body).queryAllByRole("row")).toHaveLength(names.length);
      expect(screen.getAllByRole("columnheader")).toHaveLength(2);
      unmount();
    }
  });

  it("scrolls instead of clipping, with a box of its own unless it already sits in one", () => {
    const { container, rerender } = render(<DataTable columns={["שם"]}>{rows([])}</DataTable>);
    const box = /** @type {HTMLElement} */ (container.firstElementChild);
    expect(box).toHaveClass("overflow-x-auto", "border", "bg-surface");
    rerender(<DataTable framed={false} columns={["שם"]}>{rows([])}</DataTable>);
    expect(box).toHaveClass("overflow-x-auto");
    expect(box).not.toHaveClass("border");
  });

  it("two lines per row on a phone only when asked", () => {
    const { container, rerender } = render(<DataTable columns={["שם"]}>{rows([])}</DataTable>);
    expect(container.querySelector("table")).not.toHaveClass("table-stack--compact");
    rerender(<DataTable compact columns={["שם"]}>{rows([])}</DataTable>);
    expect(container.querySelector("table")).toHaveClass("table-stack--compact");
  });
});
