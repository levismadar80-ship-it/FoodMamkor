import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("next-intl", () => ({ useTranslations: () => (k) => k }));
import DiscoveryFilterButton from "@/components/DiscoveryFilterButton";

// MEH-3080 (Sapir 15/12): once the city left the /experiences «סינון» sheet the
// sheet was empty, yet the button stayed. A page with nothing to filter
// registers without a filter, and the header must not hold an empty slot for it.
describe("DiscoveryFilterButton slot", () => {
  it("holds a slot only until the page registers", () => {
    const { container, rerender } = render(<DiscoveryFilterButton toolbar={null} reserve />);
    expect(container.innerHTML).toContain("data-filter-slot-pending");
    rerender(<DiscoveryFilterButton toolbar={{ route: "/experiences" }} reserve />);
    expect(container.innerHTML).not.toContain("data-filter-slot-pending");
    expect(screen.queryByRole("button")).toBeNull();
  });

  // /rescue on a phone: the bags arrive, there is one, and the row must not move.
  it("keeps the slot for a page that has no filter now and asks for the place", () => {
    const { container } = render(<DiscoveryFilterButton toolbar={{ route: "/rescue", keepFilterSlot: true }} reserve />);
    expect(container.innerHTML).toContain("data-filter-slot-pending");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows the button when the page registers a filter", () => {
    render(<DiscoveryFilterButton toolbar={{ route: "/events", onOpen: () => {}, filterLabel: "סינון" }} reserve />);
    expect(screen.getByTestId("header-discovery-filters")).toBeTruthy();
  });
});
