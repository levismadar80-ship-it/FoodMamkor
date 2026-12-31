import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import FactList from "@/components/ui/FactList";

const products = { key: "p", term: "מוצרים", value: "₪40", testId: "p" };
const delivery = { key: "d", term: "משלוח", value: 0, testId: "d" };
// A <div> around each pair is the only generic element inside the list.
const rowsOf = () => within(screen.getByTestId("list")).getAllByRole("generic");
const total = { key: "t", term: "סה״כ", value: "₪40", testId: "t", total: true };

describe("ui/FactList", () => {
  it("draws nothing for no rows", () => {
    const { container } = render(<FactList rows={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("a total on its own has no line above it", () => {
    render(<FactList rows={[total]} testId="list" />);
    const [row] = rowsOf();
    expect(row).toHaveClass("font-bold");
    expect(row).not.toHaveClass("border-t");
  });

  it("many rows: terms and values pair up, the total is bold under a line", () => {
    render(<FactList rows={[products, delivery, total]} testId="list" className="mt-4" />);
    expect(screen.getByTestId("list").tagName).toBe("DL");
    expect(screen.getByTestId("list")).toHaveClass("text-sm", "mt-4");
    expect(screen.getAllByRole("term").map((n) => n.textContent)).toEqual(["מוצרים", "משלוח", "סה״כ"]);
    expect(screen.getAllByRole("definition").map((n) => n.textContent)).toEqual(["₪40", "0", "₪40"]);
    expect(screen.getByTestId("p")).toHaveClass("tabular-nums", "text-text", "text-end");
    expect(screen.getByText("מוצרים")).toHaveClass("text-fg-muted");
    const [first, , last] = rowsOf();
    expect(first).toHaveClass("flex", "justify-between");
    expect(last).toHaveClass("font-bold", "border-t", "border-border");
  });

  it("layout above stacks the term over the value", () => {
    render(<FactList rows={[products]} layout="above" testId="list" />);
    expect(rowsOf()[0]).not.toHaveClass("flex");
    expect(screen.getByTestId("p")).not.toHaveClass("text-end");
  });
});
