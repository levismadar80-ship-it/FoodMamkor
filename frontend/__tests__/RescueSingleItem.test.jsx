// MEH-4421: a single item («פריט אחד») is published as a rescue offer with an
// item_name. The row, the map row and the publish payload must treat it as an
// item, and a bag must look exactly as before.
import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "../messages/he.json";

// The heart of the row (CardHeart) reads the session.
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null, loading: false }) }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(() => Promise.resolve({ data: [] })), post: vi.fn() } }));

const HOUR = 3_600_000;
const ITEM_PHOTO = "https://res.cloudinary.com/x/image/upload/cake.jpg";
const BIZ_PHOTO = "https://res.cloudinary.com/x/image/upload/shop.jpg";

function wrap(ui) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      {ui}
    </NextIntlClientProvider>,
  );
}

const base = (extra) => ({
  id: "of1",
  slug: "bag",
  price_agorot: 8000,
  qty_left: 1,
  typical_items: [],
  pickup_start: new Date(Date.now() + 2 * HOUR).toISOString(),
  pickup_end: new Date(Date.now() + 3 * HOUR).toISOString(),
  producer: { id: "p1", name: "קונדיטוריה רוזה", city: "בית שמש", image_url: BIZ_PHOTO },
  ...extra,
});

describe("BagRow: a single item", () => {
  let BagRow;
  beforeAll(async () => {
    ({ default: BagRow } = await import("@/components/rescue/BagRow"));
  });

  it("is headed by the item, with the business and the reason below it, and shows its own photo", () => {
    wrap(
      <BagRow
        offer={base({ item_name: "עוגת גבינה שלמה", reason: "cancelled_order", item_image_url: ITEM_PHOTO, value_min_agorot: 14000 })}
      />,
    );
    expect(screen.getByTestId("rescue-row-name").textContent).toBe("עוגת גבינה שלמה");
    const where = screen.getByTestId("rescue-row-where").textContent;
    expect(where).toContain("קונדיטוריה רוזה");
    expect(where).toContain("הזמנה בוטלה");
    // Every dot is glued to the word before it: a wrapped line never opens with one.
    expect(where).toBe("קונדיטוריה רוזה\u00A0· הזמנה בוטלה\u00A0· בית שמש");
    expect(screen.getByTestId("rescue-row-image").style.backgroundImage).toContain("cake.jpg");
    expect(screen.getByTestId("rescue-row-stock").textContent).toBe("נשאר 1");
    // A real regular price, so it is struck (a bag's worth is not).
    expect(screen.getByTestId("rescue-row-worth").tagName).toBe("S");
    expect(screen.getByTestId("rescue-row-worth-sr").textContent).toBe("שווי 140\u00A0₪, משלמים 80\u00A0₪");
  });

  it("a free-typed item with no reason shows only the business on the second line", () => {
    wrap(<BagRow offer={base({ item_name: "מגש פסטה", reason: null })} />);
    const where = screen.getByTestId("rescue-row-where").textContent;
    expect(where.startsWith("קונדיטוריה רוזה")).toBe(true);
    expect(where).not.toContain("הזמנה בוטלה");
    expect(screen.getByTestId("rescue-row-image").style.backgroundImage).toContain("shop.jpg");
    expect(screen.queryByTestId("rescue-row-worth")).toBeNull();
  });

  it("a bag is still headed by the business, and a reason on a bag is not shown", () => {
    wrap(<BagRow offer={base({ typical_items: ["לחם"], reason: "leftover" })} />);
    expect(screen.getByTestId("rescue-row-name").textContent).toBe("קונדיטוריה רוזה");
    expect(screen.getByTestId("rescue-row-where").textContent).not.toContain("נשאר מהיום");
  });
});

describe("itemPayload", () => {
  let itemPayload;
  let itemIncomplete;
  let EMPTY_ITEM;
  beforeAll(async () => {
    ({ itemPayload, itemIncomplete, EMPTY_ITEM } = await import("@/components/dashboard/RescueItemFields"));
  });

  it("a bag sends no item fields, and no reason", () => {
    expect(itemPayload({ ...EMPTY_ITEM, name: "x", description: "y", imageUrl: "z", reason: "leftover" })).toEqual({});
  });

  it("a name typed before a product was picked is not sent with the product", () => {
    expect(itemPayload({ ...EMPTY_ITEM, kind: "item", name: "חצי עוגה", productId: "pr1" })).toEqual({ product_id: "pr1" });
  });

  it("«פריט אחר» without a name cannot be published (it would go out as a bag)", () => {
    expect(itemIncomplete({ ...EMPTY_ITEM, kind: "item", name: "  " })).toBe(true);
    expect(itemIncomplete({ ...EMPTY_ITEM, kind: "item", name: "עוגה" })).toBe(false);
    expect(itemIncomplete({ ...EMPTY_ITEM, kind: "item", productId: "pr1" })).toBe(false);
    expect(itemIncomplete(EMPTY_ITEM)).toBe(false);
  });

  it("an item from the product list sends the product and never a worth", () => {
    const out = itemPayload({ ...EMPTY_ITEM, kind: "item", productId: "pr1", reason: "made_extra" });
    expect(out).toEqual({ product_id: "pr1", reason: "made_extra" });
    expect("value_min_agorot" in out).toBe(false);
  });

  it("a free-typed item sends the regular price the business typed, in agorot", () => {
    const out = itemPayload({ ...EMPTY_ITEM, kind: "item", name: "עוגת שוקולד", regularPrice: "120.5" });
    expect(out.value_min_agorot).toBe(12050);
  });

  it("an empty or zero regular price sends nothing, and a listed product never sends one", () => {
    expect("value_min_agorot" in itemPayload({ ...EMPTY_ITEM, kind: "item", name: "עוגת שוקולד", regularPrice: "" })).toBe(false);
    expect("value_min_agorot" in itemPayload({ ...EMPTY_ITEM, kind: "item", name: "עוגת שוקולד", regularPrice: "0" })).toBe(false);
    expect("value_min_agorot" in itemPayload({ ...EMPTY_ITEM, kind: "item", productId: "pr1", regularPrice: "50" })).toBe(false);
  });

  it("a free-typed item sends trimmed text and the photo", () => {
    expect(
      itemPayload({ ...EMPTY_ITEM, kind: "item", name: "  עוגת שוקולד ", description: " קוטר 22 ", imageUrl: ITEM_PHOTO }),
    ).toEqual({ item_name: "עוגת שוקולד", item_description: "קוטר 22", item_image_url: ITEM_PHOTO });
  });
});

describe("MapRescueRow: a single item", () => {
  it("names the item instead of «סל הפתעה»", async () => {
    vi.stubEnv("NEXT_PUBLIC_RESCUE_BAGS_ENABLED", "true");
    const { default: MapRescueRow } = await import("@/app/[locale]/map/components/MapRescueRow");
    const rescue_today = {
      offer_id: "of1",
      price_agorot: 8000,
      item_name: "עוגת גבינה שלמה",
      pickup_start: base({}).pickup_start,
      pickup_end: base({}).pickup_end,
      qty_left: 1,
    };
    wrap(<MapRescueRow producer={{ rescue_today }} />);
    const row = screen.getByTestId("map-rescue-row");
    expect(row.textContent).toContain("עוגת גבינה שלמה");
    expect(row.textContent).not.toContain("סל הפתעה");
    vi.unstubAllEnvs();
  });
});

describe("HubFaqLink on a single-item page", () => {
  it("does not offer «מה בסל»", async () => {
    const { default: HubFaqLink } = await import("@/components/HubFaqLink");
    wrap(<HubFaqLink hub="rescue" variant="detail" item />);
    const text = screen.getByTestId("hub-faq-link-detail").textContent;
    expect(text).not.toContain("מה בסל");
    expect(text).toBe(he.hub_faq.detail_groupBuys);
  });
});
