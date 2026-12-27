// @ts-check
/**
 * The /rescue bag card's rating (Sapir 05/12/2026, as Too Good To Go shows
 * it): «★ 4.6 (12)» from 3 reviews (hasCardRating), the bare count at 1–2
 * (cardReviewCountOnly, MEH-3080), nothing at 0. The logo is
 * MEH-4340's.
 *
 * Shown red against the old row (PR body): no rating rendered.
 */
import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "../messages/he.json";
import BagRow from "@/components/rescue/BagRow";

// The heart of the row (CardHeart) reads the session.
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null, loading: false }) }));

const HOUR = 3_600_000;

function wrap(ui) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      {ui}
    </NextIntlClientProvider>,
  );
}

const offer = (producer) => ({
  id: "of1",
  price_agorot: 1500,
  value_min_agorot: 4500,
  qty_left: 2,
  pickup_start: new Date(Date.now() + HOUR).toISOString(),
  pickup_end: new Date(Date.now() + 2 * HOUR).toISOString(),
  typical_items: ["לחם"],
  producer: { id: "p1", name: "מאפיית הכרמל", city: "חיפה", ...producer },
});

describe("BagRow rating", () => {
  it("12 reviews: «★ 4.6 (12)»", () => {
    wrap(<BagRow offer={offer({ avg_rating: 4.6, reviews_count: 12 })} />);
    expect(screen.getByTestId("rescue-row-rating").textContent).toContain("4.6 (12)");
  });

  // MEH-3080: 1–2 reviews → the count alone, as on the listing cards.
  it.each([
    [1, "ביקורת אחת"],
    [2, "שתי ביקורות"],
  ])("%i review(s): the count alone, no star or average", (n, text) => {
    wrap(<BagRow offer={offer({ avg_rating: 5, reviews_count: n })} />);
    expect(screen.queryByTestId("rescue-row-rating")).toBeNull();
    expect(screen.getByTestId("rescue-row-review-count")).toHaveTextContent(text);
  });

  it("0 reviews: neither rating nor count; 3+: no count line", () => {
    const { unmount } = wrap(<BagRow offer={offer({ avg_rating: 0, reviews_count: 0 })} />);
    expect(screen.queryByTestId("rescue-row-rating")).toBeNull();
    expect(screen.queryByTestId("rescue-row-review-count")).toBeNull();
    unmount();
    wrap(<BagRow offer={offer({ avg_rating: 4.6, reviews_count: 12 })} />);
    expect(screen.queryByTestId("rescue-row-review-count")).toBeNull();
  });
});
