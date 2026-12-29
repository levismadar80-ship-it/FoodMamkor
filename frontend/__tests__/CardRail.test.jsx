/** MEH-4467 — CardRail: every card is in the one row, at 0, 1, 2, 3 and many. */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import CardRail from "@/components/ui/CardRail";

const cards = (n) => Array.from({ length: n }, (_, i) => <p key={i}>{`card ${i}`}</p>);

describe("CardRail", () => {
  it.each([0, 1, 2, 3, 6])("draws all %i cards as items of one list", (n) => {
    render(<CardRail>{cards(n)}</CardRail>);
    expect(screen.queryAllByRole("listitem")).toHaveLength(n);
    expect(screen.queryAllByText(/^card/).map((card) => card.textContent)).toEqual(Array.from({ length: n }, (_, i) => `card ${i}`));
  });

  it("three cards fill the row, a fourth makes them narrower so the next one shows", () => {
    const { rerender } = render(<CardRail>{cards(3)}</CardRail>);
    const three = screen.getByRole("list").className;
    rerender(<CardRail>{cards(4)}</CardRail>);
    const four = screen.getByRole("list").className;
    expect(three).toContain("/3)]");
    expect(four).toContain("/3.3)]");
  });

  it("fill lets one card take the row and two share it; three keep a third", () => {
    const { rerender } = render(<CardRail fill>{cards(1)}</CardRail>);
    expect(screen.getByRole("list").className).toContain("md:auto-cols-[100%]");
    rerender(<CardRail fill>{cards(2)}</CardRail>);
    expect(screen.getByRole("list").className).toContain("/2)]");
    rerender(<CardRail fill>{cards(3)}</CardRail>);
    expect(screen.getByRole("list").className).toContain("/3)]");
  });

  describe("with a mouse", () => {
    afterEach(() => vi.restoreAllMocks());
    it("an arrow appears where cards are hidden, and moves the row", () => {
      vi.stubGlobal("matchMedia", (q) => ({ matches: q.includes("pointer: fine"), media: q, addEventListener() {}, removeEventListener() {} }));
      vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(2000);
      vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
      render(<div dir="rtl"><CardRail>{cards(6)}</CardRail></div>);
      const list = screen.getByRole("list");
      list.scrollBy = vi.fn();
      const arrows = screen.getAllByRole("button", { hidden: true });
      expect(arrows).toHaveLength(1);
      fireEvent.click(arrows[0]);
      expect(list.scrollBy).toHaveBeenCalledWith(expect.objectContaining({ left: -800 }));
      vi.unstubAllGlobals();
    });
  });
});
