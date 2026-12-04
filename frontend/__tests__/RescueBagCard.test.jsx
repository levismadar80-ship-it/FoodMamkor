/**
 * The bag card (Sapir 04/12/2026, «כמו Too Good To Go»): the business photo
 * on top carries the stock count and the business name (with its logo when
 * there is one); under it the rating, only when the business has one.
 *
 * Shown red against the old row (staging's BagRow.jsx): the first three
 * cases fail, «no rating yet» passes on both (the old row had no rating).
 */
import { describe, it, expect, vi } from "vitest";
import { screen, within } from "@testing-library/react";

import { renderHe as render } from "./helpers/render-with-he";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>
      {children}
    </a>
  ),
}));

const { default: BagRow } = await import("@/components/rescue/BagRow");

const HOUR = 3_600_000;
function offer(producer = {}) {
  const now = Date.now();
  return {
    id: "o1",
    date: "2026-12-04",
    qty_left: 2,
    qty_total: 4,
    price_agorot: 2500,
    value_min_agorot: 7500,
    pickup_start: new Date(now + 3 * HOUR).toISOString(),
    pickup_end: new Date(now + 4 * HOUR).toISOString(),
    cancel_until: new Date(now + 2 * HOUR).toISOString(),
    producer: { id: "p1", name: "מאפיית הבוקר", city: "חיפה", location_city: "חיפה", ...producer },
    typical_items: ["לחם"],
    distance_km: null,
  };
}

describe("bag card", () => {
  it("the name and the stock count sit on the photo", () => {
    render(<BagRow offer={offer({ image_url: "https://res.cloudinary.com/x/image/upload/v1/p.jpg" })} />);
    const cover = screen.getByTestId("rescue-row-image");
    expect(within(cover).getByTestId("rescue-row-name").textContent).toBe("מאפיית הבוקר");
    expect(within(cover).getByTestId("rescue-row-stock").textContent).toBe("נשארו 2");
  });

  it("a logo shows as a disc beside the name; none, no disc", () => {
    const { unmount } = render(
      <BagRow offer={offer({ logo_url: "https://res.cloudinary.com/x/image/upload/v1/logo.png" })} />,
    );
    const name = screen.getByTestId("rescue-row-name");
    expect(name.previousElementSibling?.getAttribute("style")).toContain("logo.png");
    unmount();
    render(<BagRow offer={offer()} />);
    expect(screen.getByTestId("rescue-row-name").previousElementSibling).toBeNull();
  });

  it("a rating shows with one decimal", () => {
    render(<BagRow offer={offer({ avg_rating: 4.6 })} />);
    expect(screen.getByTestId("rescue-row-rating").textContent).toBe("4.6");
  });

  it("no rating yet shows no star", () => {
    render(<BagRow offer={offer({ avg_rating: null })} />);
    expect(screen.queryByTestId("rescue-row-rating")).toBeNull();
  });
});
