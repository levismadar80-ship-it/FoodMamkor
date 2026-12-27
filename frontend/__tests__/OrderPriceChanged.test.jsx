/**
 * MEH-4467: the business changes a price while the buyer fills in the order.
 * She sees the new total before anything is sent; the next tap sends.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";

const { push, auth } = vi.hoisted(() => ({
  push: vi.fn(),
  auth: { user: { id: "u1", name: "דנה לוי", phone: "+972501234567", phone_verified: true } },
}));
vi.mock("@/i18n/navigation", async () => ({
  Link: (await import("./helpers/plain-link")).PlainLink,
  useRouter: () => ({ push }),
}));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn(), get: vi.fn() } }));
vi.mock("@/lib/auth-context", () => ({ useOptionalAuth: () => auth }));

import api from "@/lib/api";
import OrderSheet, { forgetOrderDrafts } from "@/components/public/OrderSheet";
import { forgetSendMemory } from "@/lib/send-once";

const PRODUCER = "7e57a6f0-0000-4000-8000-000000000007";
const BREAD = "0a000000-0000-4000-8000-00000000000a";
const SENT = { data: { id: "0c000000-0000-4000-8000-00000000000c", status_token: "t".repeat(43) } };
const MENU = {
  producer_id: PRODUCER, min_order_agorot: null, cancel_cutoff_hours: 12, lead_time_hours: 0, business_id_number: "512345678",
  products: [{
    id: BREAD, name: "חלה", image_url: null, price_min_agorot: 2800, price_max_agorot: 2800,
    price_unit: "unit", price_is_estimate: false, in_stock: true, contains_alcohol: false,
  }],
  slots: [{ start: "2026-11-20T08:00:00Z", end: "2026-11-20T09:00:00Z", fulfilment: "pickup", alcohol_ok: true }],
};
const quoteOf = (agorot, has_estimate = false) => ({ subtotal_agorot: agorot, delivery_fee_agorot: 0, total_agorot: agorot, has_estimate });
const CHANGED = he.producer.detail.order_sheet.price_changed;

/** What the quote route answers now: a quote, or null for a failure. */
let price;
/** What a second read of the menu answers. */
const menuAt = (agorot, estimate) => ({ ...MENU, products: [{ ...MENU.products[0], price_min_agorot: agorot, price_max_agorot: agorot, price_is_estimate: estimate }] });
const sends = () => vi.mocked(api.post).mock.calls.filter(([to]) => to === "/product-orders");

async function openSheet() {
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderSheet producer={{ id: PRODUCER }} menu={MENU} picks={{ [BREAD]: 1 }} onClose={() => {}} />
    </NextIntlClientProvider>,
  );
  await waitFor(() => expect(screen.getByTestId("order-sheet-total").textContent).toContain("28"));
}
async function tapSend() {
  await waitFor(() => expect(screen.getByTestId("order-sheet-send").disabled).toBe(false));
  fireEvent.submit(screen.getByTestId("order-sheet"));
}

beforeEach(() => {
  localStorage.clear();
  forgetOrderDrafts();
  forgetSendMemory();
  push.mockReset();
  price = quoteOf(2800);
  vi.mocked(api.get).mockReset();
  vi.mocked(api.get).mockImplementation(async () => ({ data: menuAt(price.total_agorot, price.has_estimate) }));
  vi.mocked(api.post).mockReset();
  vi.mocked(api.post).mockImplementation(async (url) => {
    if (url !== "/product-orders/quote") return SENT;
    if (!price) throw new Error("Network Error");
    return { data: price };
  });
});

describe("a price that changed while the order sheet was open", () => {
  it.each([["the total", quoteOf(5600), "56"], ["only the «up to» mark", quoteOf(2800, true), "28"]])(
    "%s: nothing is sent, the new price is shown, and the next tap sends once",
    async (_what, now, shown) => {
      await openSheet();
      price = now;
      await tapSend();
      expect(await screen.findByText(CHANGED)).toBeTruthy();
      expect(sends()).toHaveLength(0);
      expect(screen.getByTestId("order-sheet-total").textContent).toContain(shown);
      await tapSend();
      await waitFor(() => expect(push).toHaveBeenCalledOnce());
      expect(sends()).toHaveLength(1);
    },
  );

  it("the price beside the product changes with the total", async () => {
    await openSheet();
    price = quoteOf(5600);
    await tapSend();
    await waitFor(() => expect(screen.getByTestId("order-sheet-line-price").textContent).toContain("56"));
  });

  it("a menu that cannot be read again leaves the sheet open with the new total", async () => {
    await openSheet();
    price = quoteOf(5600);
    vi.mocked(api.get).mockRejectedValue(new Error("Network Error"));
    await tapSend();
    expect(await screen.findByText(CHANGED)).toBeTruthy();
    expect(screen.getByTestId("order-sheet-total").textContent).toContain("56");
    await tapSend();
    await waitFor(() => expect(push).toHaveBeenCalledOnce());
  });

  it("control: the same price is sent on the first tap", async () => {
    await openSheet();
    await tapSend();
    await waitFor(() => expect(push).toHaveBeenCalledOnce());
    expect(screen.queryByText(CHANGED)).toBeNull();
  });

  it("a price check that fails does not hold the order back", async () => {
    await openSheet();
    price = null;
    await tapSend();
    await waitFor(() => expect(push).toHaveBeenCalledOnce());
    expect(sends()).toHaveLength(1);
  });
});
