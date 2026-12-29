import { describe, it, expect } from "vitest";
import { createRef } from "react";
import { render, screen } from "@testing-library/react";
import RowList from "@/components/ui/RowList";
import { rowListLook } from "@/components/ui/row-list-look";

const rows = (n) => Array.from({ length: n }, (_, i) => <li key={i}>שורה {i + 1}</li>);

describe("ui/RowList", () => {
  it.each([0, 1, 3])("a named list of %s rows", (n) => {
    render(<RowList aria-label="רשימה">{rows(n)}</RowList>);
    expect(screen.getByRole("list", { name: "רשימה" }).tagName).toBe("UL");
    expect(screen.queryAllByRole("listitem")).toHaveLength(n);
  });

  it.each([
    [undefined, "divide-y divide-border"],
    ["none", "divide-y divide-border"],
    ["lines", "divide-y divide-border border-y border-border"],
    ["box", "divide-y divide-border border border-border rounded-lg bg-surface"],
    ["odd", "divide-y divide-border"],
  ])("edge %s", (edge, look) => {
    expect(rowListLook(edge)).toBe(look);
    render(<RowList edge={edge} data-testid="l">{rows(2)}</RowList>);
    expect(screen.getByTestId("l").className).toBe(look);
  });

  it("takes another tag, a place, and passes the ref and attributes on", () => {
    const ref = createRef();
    render(
      <RowList as="ol" ref={ref} tabIndex={-1} className="mt-2" data-testid="l">
        {rows(1)}
      </RowList>,
    );
    const list = screen.getByTestId("l");
    expect(list.tagName).toBe("OL");
    expect(ref.current).toBe(list);
    expect(list).toHaveAttribute("tabindex", "-1");
    expect(list).toHaveClass("mt-2", "divide-border");
  });
});
