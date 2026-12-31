/**
 * MEH-4821 — an order below the business's minimum: the sheet greyed «שליחת
 * הבקשה» and said only that the sum is too low, not how much is missing, which
 * the order bar and /cart both say. Seen on the live site, 31/12/2026.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";

vi.mock("@/i18n/navigation", async () => ({ Link: (await import("next/link")).default, useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn(), get: vi.fn() } }));

import api from "@/lib/api";
import OrderSheet, { forgetOrderDrafts } from "@/components/public/OrderSheet";

const ROLL = "0a000000-0000-4000-8000-00000000000a";
const REFUSAL = he.error.api.order_below_minimum;

function open(minimum) {
  const menu = {
    producer_id: "a", min_order_agorot: minimum, cancel_cutoff_hours: 12, lead_time_hours: 0, business_id_number: "512345678", pickup_points: [],
    products: [{ id: ROLL, name: "מגולגלות", image_url: null, price_min_agorot: 9000, price_max_agorot: 9000, price_unit: "unit", price_is_estimate: false, in_stock: true, contains_alcohol: false }],
    slots: [{ start: "2026-11-20T08:00:00Z", end: "2026-11-20T09:00:00Z", fulfilment: "pickup", alcohol_ok: true, location_id: null, zone_name: null }],
  };
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderSheet producer={{ id: "a", locations: [], delivery_areas: [] }} menu={menu} picks={{ [ROLL]: 1 }} onClose={() => {}} />
    </NextIntlClientProvider>,
  );
}
const refuse = () => vi.mocked(api.post).mockRejectedValue({ response: { status: 409, data: { detail: { code: "order_below_minimum", message: REFUSAL } } } });

beforeEach(() => {
  forgetOrderDrafts();
  vi.mocked(api.post).mockReset();
});

describe("an order below the business's minimum", () => {
  it("says beside the send button how much is missing, once", async () => {
    refuse();
    open(10000);
    const footer = screen.getByTestId("order-sheet-footer");
    expect(await within(footer).findByText(/חסרים עוד.*10.*למינימום/)).toBeVisible();
    expect(screen.queryByText(REFUSAL)).not.toBeInTheDocument();
    expect(screen.getByTestId("order-sheet-send")).toBeDisabled();
  });

  it("keeps the server's words when the menu on screen does not explain them", async () => {
    refuse();
    open(null);
    expect(await screen.findByText(REFUSAL)).toBeVisible();
    expect(screen.queryByTestId("order-sheet-below-minimum")).not.toBeInTheDocument();
  });

  it("draws nothing at or above the minimum", async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { subtotal_agorot: 9000, delivery_fee_agorot: 0, total_agorot: 9000, has_estimate: false } });
    open(9000);
    expect(await screen.findByTestId("order-sheet-total")).toBeVisible();
    expect(screen.queryByTestId("order-sheet-below-minimum")).not.toBeInTheDocument();
  });
});
