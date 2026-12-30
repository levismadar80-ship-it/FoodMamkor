/**
 * MEH-4111 — the buyer's order page paints once. The business block
 * (GET /producers/{id}) used to arrive ~150px tall after the order had painted
 * and pushed everything under it down (CLS 0.129 on /order/<id>, PR 5622's
 * E2E run). The page now keeps its loader, marked data-route-loader so the
 * footer waits too (globals.css), until the business read and sign-in have
 * answered. A failed business read counts as answered.
 *
 * Shown failing: with the page gated on the order alone (the old
 * `{order && <OrderStatusView …/>}`), the first case goes red at
 * "no order view while the business read is in flight".
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { SWRConfig } from "swr";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={typeof href === "string" ? href : "#"} {...rest}>{children}</a>,
  useRouter: () => ({ push: vi.fn() }),
  getPathname: ({ href }) => (typeof href === "string" ? href : "/"),
}));
vi.mock("@/lib/contact-tracking", () => ({ trackPrimaryCtaClick: vi.fn() }));
const auth = vi.hoisted(() => ({ value: /** @type {any} */ (null) }));
// MEH-2526: «קבלת עדכונים» under the business row reads useAuth; a guest here, the paint is what is tested.
vi.mock("@/lib/auth-context", () => ({ useOptionalAuth: () => auth.value, useAuth: () => ({ user: null }) }));

import api from "@/lib/api";
import { GetProducerProducersProducerIdGetResponse } from "@/lib/generated/api.zod";
import OrderStatusClient from "@/app/[locale]/order/[id]/OrderStatusClient";
import { contractRow, uuidFor } from "./helpers/contract-row";

const ID = "0a000000-0000-4000-8000-00000000000a";
const PRODUCER = uuidFor("bakery");
const TOKEN = "t".repeat(43);

const order = {
  id: ID, producer_id: PRODUCER, status: "pending", fulfilment: "pickup",
  slot_start: "2026-11-20T07:00:00Z", slot_end: "2026-11-20T08:00:00Z",
  items: [{ name: "חלה", qty: 2, unit_price_agorot: 2800, price_unit: "unit", price_is_estimate: false, contains_alcohol: false }],
  estimated_total_agorot: 5600, final_total_agorot: null, delivery_fee_agorot: 0, delivery_city: null,
  customer_name: "דנה", note: null, proposal: null, created_at: "2026-11-18T10:00:00Z",
  expires_at: "2026-11-18T18:00:00Z", producer_name: "המאפייה של רותי", pickup_address: null,
  phone_masked: "••••••••••67", pickup_code: null, can_cancel: true,
};
const business = contractRow(GetProducerProducersProducerIdGetResponse, { id: PRODUCER, name: "המאפייה של רותי", slug: "rutis-bakery" });

/** A business read the test answers by hand. */
function heldBusinessRead() {
  /** @type {{ resolve: (v: any) => void, reject: (e: any) => void }} */
  const hold = /** @type {any} */ ({});
  vi.mocked(api.get).mockReturnValue(new Promise((resolve, reject) => Object.assign(hold, { resolve, reject })));
  return hold;
}

const mount = () => {
  window.location.hash = `#t=${TOKEN}`;
  return render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrderStatusClient orderId={ID} />
      </NextIntlClientProvider>
    </SWRConfig>,
  );
};

beforeEach(() => {
  vi.clearAllMocks();
  auth.value = null;
  vi.mocked(api.post).mockResolvedValue({ data: order });
});

describe("the order page paints once (MEH-4111)", () => {
  it("control: the business fixture parses as a business page", () => {
    expect(GetProducerProducersProducerIdGetResponse.safeParse(business).success).toBe(true);
  });

  it("keeps the loader until the business read answers, then shows the order with its business block", async () => {
    const hold = heldBusinessRead();
    await act(async () => mount());
    expect(api.post).toHaveBeenCalled();
    expect(api.get).toHaveBeenCalledWith(`/producers/${PRODUCER}`, undefined);
    expect(screen.queryByTestId("order-status"), "no order view while the business read is in flight").toBeNull();
    const loader = screen.getByTestId("order-status-loading");
    expect(loader.closest("[data-route-loader]"), "the loader holds the footer back").not.toBeNull();

    await act(async () => hold.resolve({ data: business }));
    expect(screen.getByTestId("order-status")).toBeTruthy();
    expect(screen.getByTestId("order-business")).toBeTruthy();
    // MEH-2526: the real page fills the slot — «קבלת עדכונים» is inside the block, in the same paint.
    expect(within(screen.getByTestId("order-business")).getByTestId("order-business-updates")).toBeTruthy();
    expect(screen.queryByTestId("order-status-loading")).toBeNull();
  });

  // MEH-4859: the page hands the business it read to the «who got it» line.
  it("names the person who got the request, from the same business read", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { ...business, contact_name: "רותי כהן" } });
    await act(async () => mount());
    expect(screen.getByTestId("order-sent-to").textContent).toContain("רותי כהן");
  });

  it("a business read that fails still shows the order, without the business's name and button", async () => {
    const hold = heldBusinessRead();
    await act(async () => mount());
    await act(async () => hold.reject({ response: { status: 404 } }));
    expect(screen.getByTestId("order-status")).toBeTruthy();
    expect(screen.queryByTestId("order-business-link")).toBeNull();
    expect(screen.getByTestId("order-problem")).toBeTruthy(); // help stays
  });

  it("waits for sign-in too: the account offer is part of the first paint", async () => {
    vi.mocked(api.get).mockResolvedValue({ data: business });
    auth.value = { loading: true, user: null };
    const view = await act(async () => mount());
    expect(screen.queryByTestId("order-status")).toBeNull();
    auth.value = { loading: false, user: null };
    await act(async () => view.rerender(
      <SWRConfig value={{ provider: () => new Map() }}>
        <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
          <OrderStatusClient orderId={ID} />
        </NextIntlClientProvider>
      </SWRConfig>,
    ));
    expect(screen.getByTestId("order-status")).toBeTruthy();
    expect(screen.getByTestId("order-account-offer")).toBeTruthy();
  });
});
