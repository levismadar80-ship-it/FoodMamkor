// Admin lists, 20 rows a page (Sapir 23/12): the shared hook and frame.
// Cells: 0 / 1 / 20 / 21 / 45 rows, a filter change, a delete on the last page.
import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import { AdminPagedList } from "@/components/admin/AdminPaged";

const rows = (n) => Array.from({ length: n }, (_, i) => i + 1);
const ui = (list, resetKey) => (
  <NextIntlClientProvider locale="he" messages={he}>
    <AdminPagedList rows={list} resetKey={resetKey}>
      {(shown) => shown.map((n) => <p key={n} data-testid="row">{n}</p>)}
    </AdminPagedList>
  </NextIntlClientProvider>
);
const shown = () => screen.queryAllByTestId("row").map((r) => Number(r.textContent));
const range = () => screen.queryByTestId("paged-range")?.textContent;
const page = (n) => screen.getByRole("button", { name: `עמוד ${n}` });

describe("AdminPagedList", () => {
  it.each([0, 1, 20])("%i rows: every row, no pager and no count line", (n) => {
    render(ui(rows(n)));
    expect(shown()).toEqual(rows(n));
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(range()).toBeUndefined();
  });

  it("21 rows: 20 and then 1, with the range above", () => {
    render(ui(rows(21)));
    expect(shown()).toEqual(rows(20));
    expect(range()).toBe("1–20 מתוך 21");
    fireEvent.click(page(2));
    expect(shown()).toEqual([21]);
    expect(range()).toBe("21–21 מתוך 21");
  });

  it("a filter change goes back to page 1, also when the old filter returns", () => {
    const { rerender } = render(ui(rows(45), "a"));
    fireEvent.click(page(3));
    expect(shown()).toEqual([41, 42, 43, 44, 45]);
    rerender(ui(rows(45), "b"));
    expect(shown()[0]).toBe(1);
    rerender(ui(rows(45), "a"));
    expect(shown()[0]).toBe(1);
  });

  it("deleting the only row of the last page shows the page before it", () => {
    const { rerender } = render(ui(rows(41)));
    fireEvent.click(page(3));
    rerender(ui(rows(40)));
    expect(shown()).toEqual(rows(40).slice(20));
    expect(page(2)).toHaveAttribute("aria-current", "page");
  });
});
