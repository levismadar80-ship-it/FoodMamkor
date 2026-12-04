// @ts-check
/**
 * The /rescue bag card's logo and rating (Sapir 05/12/2026, as Too Good To Go
 * shows them). Logo: a disc on the photo's corner, the whole tile without a
 * photo, the basket without either. Rating: «★ 4.6 (12)» from 3 reviews
 * (hasCardRating), none below.
 *
 * Shown red against the old row (PR body): no logo and no rating rendered.
 */
import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "../messages/he.json";
import BagRow from "@/components/rescue/BagRow";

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

const LOGO = "https://res.cloudinary.com/demo/image/upload/logo.png";

describe("BagRow logo", () => {
  it("no logo: the basket tile, no logo", () => {
    wrap(<BagRow offer={offer({})} />);
    expect(within(screen.getByTestId("rescue-row-image")).queryByTestId("business-logo")).toBeNull();
  });

  it("a logo and no photo: the logo is the tile", () => {
    wrap(<BagRow offer={offer({ logo_url: LOGO })} />);
    const tile = screen.getByTestId("rescue-row-image");
    expect(within(tile).getByTestId("business-logo")).toBeTruthy();
  });
});

describe("BagRow rating", () => {
  it("12 reviews: «★ 4.6 (12)»", () => {
    wrap(<BagRow offer={offer({ avg_rating: 4.6, reviews_count: 12 })} />);
    expect(screen.getByTestId("rescue-row-rating").textContent).toContain("4.6 (12)");
  });

  it("2 reviews: no rating yet", () => {
    wrap(<BagRow offer={offer({ avg_rating: 5, reviews_count: 2 })} />);
    expect(screen.queryByTestId("rescue-row-rating")).toBeNull();
  });
});
