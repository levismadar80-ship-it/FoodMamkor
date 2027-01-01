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

  it("a card is as wide alone as among many, and is never stretched", () => {
    const widths = [1, 2, 3, 4, 6].map((n) => {
      const { unmount } = render(<CardRail>{cards(n)}</CardRail>);
      const found = screen.getByRole("list").className.split(" ").filter((name) => name.includes("auto-cols-"));
      unmount();
      return found.join(" ");
    });
    expect(new Set(widths)).toEqual(new Set(["auto-cols-[74%] sm:auto-cols-[min(18.375rem,100%)]"]));
  });

  it("the small size changes the phone only", () => {
    render(<CardRail size="small">{cards(2)}</CardRail>);
    expect(screen.getByRole("list").className.split(" ").filter((name) => name.includes("auto-cols-"))).toEqual(["auto-cols-[43%]", "sm:auto-cols-[min(18.375rem,100%)]"]);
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
