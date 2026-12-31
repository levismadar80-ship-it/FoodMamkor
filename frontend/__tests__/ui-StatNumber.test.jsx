import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import StatNumber from "@/components/ui/StatNumber";

describe("ui/StatNumber", () => {
  it("has one look, label above the number", () => {
    render(<StatNumber label="הזמנות" value="1,834" valueTestId="v" />);
    const value = screen.getByTestId("v");
    expect(value).toHaveClass("font-headline-lg", "text-2xl", "font-bold", "text-primary", "tabular-nums");
    expect(screen.getByText("הזמנות")).toHaveClass("text-sm", "text-fg-muted");
    expect(screen.getByText("הזמנות").compareDocumentPosition(value) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows a zero, and a note only when there is one", () => {
    const draw = (props) => (
      <section data-testid="w">
        <StatNumber label="צפיות" value={0} valueTestId="v" {...props} />
      </section>
    );
    const { rerender } = render(draw());
    expect(screen.getByTestId("v")).toHaveTextContent("0");
    expect(screen.getByTestId("w")).toHaveTextContent(/^צפיות0$/);
    rerender(draw({ note: "30 ימים" }));
    expect(screen.getByText("30 ימים")).toHaveClass("text-xs", "text-fg-muted");
  });

  it("as a dl, the label is the term of the number and the note", () => {
    render(
      <section data-testid="w">
        <StatNumber as="dl" label="סכום" value="₪40" note="החודש" className="mt-4" />
      </section>,
    );
    expect(screen.getByTestId("w").innerHTML).toMatch(/^<dl class="mt-4">/);
    expect(screen.getByRole("term")).toHaveTextContent("סכום");
    expect(screen.getAllByRole("definition").map((d) => d.textContent)).toEqual(["₪40", "החודש"]);
  });
});
