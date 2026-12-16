// MEH-4462: «מה להכין» links an owner to one group buy (?gb=<id>); the
// group-buys page opens on that card instead of the top of the list.
import { render, screen } from "@testing-library/react";
import { describe, it, expect, beforeEach, vi } from "vitest";

import useLinkedCard from "@/lib/use-linked-card";

function Page({ ids }) {
  const linked = useLinkedCard("gb", ids === null ? null : ids.length);
  return (
    <div>
      {(ids ?? []).map((id) => (
        <div key={id} data-group-buy-card={id} tabIndex={-1} data-testid={`card-${id}`} data-linked={linked === id ? "yes" : "no"} />
      ))}
    </div>
  );
}

describe("useLinkedCard", () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn();
  });

  it("no ?gb: nothing is scrolled or marked", () => {
    window.history.replaceState(null, "", "/he/producer/dashboard/group-buys");
    render(<Page ids={["a", "b"]} />);
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
    expect(screen.getByTestId("card-b").dataset.linked).toBe("no");
  });

  it("?gb=b: the second card is scrolled to, focused and marked", () => {
    window.history.replaceState(null, "", "/he/producer/dashboard/group-buys?gb=b");
    render(<Page ids={["a", "b"]} />);
    const card = screen.getByTestId("card-b");
    expect(card.dataset.linked).toBe("yes");
    expect(screen.getByTestId("card-a").dataset.linked).toBe("no");
    expect(document.activeElement).toBe(card);
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it("while the list is loading, it waits; an id that is not on the page marks nothing", () => {
    window.history.replaceState(null, "", "/he/producer/dashboard/group-buys?gb=zz");
    const { rerender } = render(<Page ids={null} />);
    rerender(<Page ids={["a"]} />);
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
    expect(screen.getByTestId("card-a").dataset.linked).toBe("no");
  });
});
