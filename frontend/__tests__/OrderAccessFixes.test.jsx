/** MEH-4467: «להזמנה» keeps the keyboard with it and does not glide for a
 * reader who asked for less motion; the order sheet links /privacy. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";

vi.mock("@/i18n/navigation", async () => ({
  useRouter: () => ({ push: vi.fn() }),
  Link: (await import("next/link")).default,
}));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn(() => new Promise(() => {})), get: vi.fn() } }));

import OrderSheet from "@/components/public/OrderSheet";
import { scrollToProducts } from "@/components/public/OrderBar";

const BREAD = "0a000000-0000-4000-8000-00000000000a";

afterEach(() => {
  delete window.matchMedia;
  document.body.innerHTML = "";
});

describe("«להזמנה»", () => {
  it.each([[true, "auto"], [false, "smooth"]])("reduced motion %s scrolls %s and moves focus to the products", (reduced, behavior) => {
    window.matchMedia = vi.fn(() => ({ matches: reduced }));
    const section = document.body.appendChild(document.createElement("section"));
    section.id = "section-products";
    section.scrollIntoView = vi.fn();
    scrollToProducts();
    expect(section.scrollIntoView).toHaveBeenCalledWith({ behavior, block: "start" });
    expect(section).toHaveFocus();
  });
});

describe("the order sheet", () => {
  it("says where the details go and links the privacy policy", () => {
    // A time to choose: a window with no time left sends nothing, so it may hide the notice.
    const start = Date.now() + 3 * 24 * 60 * 60 * 1000;
    const slot = { start: new Date(start).toISOString(), end: new Date(start + 3600000).toISOString(), fulfilment: "pickup", alcohol_ok: true };
    render(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrderSheet
          producer={{ id: "7e57a6f0-0000-4000-8000-000000000007" }}
          menu={{ cancel_cutoff_hours: 12, lead_time_hours: 0, business_id_number: "512345678", pickup_points: [], slots: [slot], products: [{ id: BREAD, name: "חלה", price_min_agorot: 2800, price_max_agorot: 2800, price_unit: "unit", in_stock: true }] }}
          picks={{ [BREAD]: 1 }}
          onClose={() => {}}
        />
      </NextIntlClientProvider>,
    );
    expect(screen.getByTestId("order-sheet-privacy-link")).toHaveAttribute("href", "/privacy");
  });
});
