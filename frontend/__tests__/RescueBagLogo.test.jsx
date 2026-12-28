// MEH-4340 (Sapir 05/12): a rescue bag shows the business's main photo AND its
// logo. Each cell of photo × logo, on both surfaces that list bags: the row
// (BagRow — /rescue and the home rescue module) and the home «מה קורה» card.
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { render, screen, act, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "../messages/he.json";

const get = vi.fn();
// The heart of the row (CardHeart) reads the session.
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null, loading: false }) }));
vi.mock("@/lib/api", () => ({ default: { get: (...a) => get(...a) } }));

const PHOTO = "https://res.cloudinary.com/x/image/upload/photo.jpg";
const LOGO = "https://res.cloudinary.com/x/image/upload/logo.png";
const HOUR = 3_600_000;

function wrap(ui) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      {ui}
    </NextIntlClientProvider>,
  );
}

const CELLS = [
  ["photo + logo", { image_url: PHOTO, logo_url: LOGO }, { photo: true, logo: true }],
  ["photo, no logo", { image_url: PHOTO }, { photo: true, logo: false }],
  ["no photo + logo", { logo_url: LOGO }, { photo: false, logo: true }],
  ["no photo, no logo", {}, { photo: false, logo: false }],
];

describe("BagRow: the business logo beside its photo", () => {
  let BagRow;
  beforeAll(async () => {
    ({ default: BagRow } = await import("@/components/rescue/BagRow"));
  });
  const offer = (producer) => ({
    id: "of1",
    slug: "bag",
    price_agorot: 1500,
    qty_left: 2,
    pickup_start: new Date(Date.now() + HOUR).toISOString(),
    pickup_end: new Date(Date.now() + 2 * HOUR).toISOString(),
    producer: { id: "p1", name: "מאפיית הכרמל", city: "חיפה", ...producer },
  });

  it.each(CELLS)("%s", (_name, producer, want) => {
    wrap(<BagRow offer={offer(producer)} />);
    const tile = screen.getByTestId("rescue-row-image");
    expect(tile.style.backgroundImage.includes("photo.jpg"), "photo").toBe(want.photo);
    const logo = screen.queryByTestId("rescue-row-logo");
    expect(!!logo, "logo").toBe(want.logo);
    if (want.logo) {
      expect(logo.querySelector("img").getAttribute("src")).toContain("logo.png");
      expect(logo.querySelector("img").className, "a logo is never cropped").toContain("object-contain");
    }
    // The basket glyph only when there is neither.
    expect(!!tile.querySelector("svg"), "basket tile").toBe(!want.photo && !want.logo);
  });

  it("with a photo, the logo sits ON the photo's corner; with none, it fills the tile", () => {
    const one = wrap(<BagRow offer={offer({ image_url: PHOTO, logo_url: LOGO })} />);
    expect(screen.getByTestId("rescue-row-logo").className).toContain("absolute");
    one.unmount();
    wrap(<BagRow offer={offer({ logo_url: LOGO })} />);
    expect(screen.getByTestId("rescue-row-logo").className).not.toContain("absolute");
  });

  // MEH-4487 (Sapir 08/12): the price is the upright display numeral of
  // ADR-039, not Cormorant italic (its thin slanted figures read as a fault).
  it("the price is upright Frank Ruhl, never Cormorant italic", () => {
    wrap(<BagRow offer={offer({})} />);
    const cls = screen.getByTestId("rescue-row-price").className.split(/\s+/);
    expect(cls).toContain("font-headline-display");
    expect(cls).not.toContain("italic");
    expect(cls).not.toContain("font-english");
  });
});

describe("HomeWhatsOn: a bag card carries the logo too", () => {
  class FakeIO {
    constructor(cb) {
      this.cb = cb;
      FakeIO.last = this;
    }
    observe() {}
    disconnect() {}
  }
  beforeEach(() => {
    window.IntersectionObserver = FakeIO;
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "true");
  });
  afterEach(() => {
    delete window.IntersectionObserver;
    vi.unstubAllEnvs();
    get.mockReset();
  });

  it("each bag shows its own business's logo; a bag without one shows none", async () => {
    const bag = (id, producer) => ({
      id,
      slug: `bag-${id}`,
      date: "2026-08-21",
      pickup_start: "2026-08-21T15:00:00Z",
      producer: { id: `p${id}`, name: `עסק ${id}`, ...producer },
    });
    const bags = [
      bag(1, { image_url: PHOTO, logo_url: LOGO }),
      bag(2, { image_url: PHOTO }),
      bag(3, { logo_url: "https://res.cloudinary.com/x/image/upload/logo3.png" }),
    ];
    get.mockImplementation((url) => Promise.resolve({ data: url === "/rescue/offers" ? bags : [] }));
    const { default: HomeWhatsOn } = await import("@/components/HomeWhatsOn");
    wrap(<HomeWhatsOn />);
    await act(async () => FakeIO.last.cb([{ isIntersecting: true }]));
    await waitFor(() => expect(screen.getAllByTestId("whats-on-row")).toHaveLength(3));
    const card = (n) => screen.getByText(`עסק ${n}`).closest('[data-testid="whats-on-row"]');
    const logo = (n) => card(n).querySelector('[data-testid="whats-on-logo"] img');
    expect(logo(1).getAttribute("src")).toContain("logo.png");
    expect(card(1).querySelector('[data-testid="whats-on-image"]').style.backgroundImage).toContain("photo.jpg");
    expect(logo(2)).toBeNull();
    expect(logo(3).getAttribute("src")).toContain("logo3.png");
  });
});
