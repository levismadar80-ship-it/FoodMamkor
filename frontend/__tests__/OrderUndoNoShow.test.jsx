// @ts-check
// MEH-4770: a «הלקוח לא הגיע» marked by mistake can be undone from the card.
// Rendered with the real he.json.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));

import api from "@/lib/api";
import OrderActions, { buttonsFor } from "@/components/dashboard/orders/OrderActions";

const NOW = new Date("2026-12-22T10:00:00Z");
const order = (status = "no_show") => ({
  id: "o-1",
  status,
  customer_phone: "972501234567",
  fulfilment: "pickup",
  slot_start: "2026-12-22T07:00:00Z",
  slot_end: "2026-12-22T08:00:00Z",
});

/** @param {(order: any) => void} [onChanged] */
const show = (onChanged = () => {}) => render(
  <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
    <OrderActions order={order()} onChanged={onChanged} />
  </NextIntlClientProvider>,
);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  vi.clearAllMocks();
});
afterEach(() => vi.useRealTimers());

describe("undo a mistaken no-show (MEH-4770)", () => {
  it("is the only button on a no-show order", () => {
    show();
    expect(within(screen.getByTestId("order-actions")).getAllByRole("button").map((b) => b.textContent)).toEqual(["לבטל את הסימון \"לא הגיע\""]);
  });

  it.each(["pending", "change_proposed", "confirmed", "ready", "handed", "declined", "cancelled", "expired"])(
    "is not offered on a %s order",
    (status) => {
      expect(buttonsFor(order(status), NOW).map((b) => b.key)).not.toContain("undo_no_show");
    },
  );

  it("is not offered when the buyer deleted the account", () => {
    expect(buttonsFor({ ...order(), customer_phone: "", source: "site" }, NOW)).toEqual([]);
  });

  it("is offered on an order the business added without a phone", () => {
    expect(buttonsFor({ ...order(), customer_phone: "", source: "owner" }, NOW)).toHaveLength(1);
  });

  it("one tap posts and hands back the server's order", async () => {
    const reopened = order("confirmed");
    vi.mocked(api.post).mockResolvedValue({ data: reopened });
    const onChanged = vi.fn();
    show(onChanged);
    fireEvent.click(screen.getByTestId("order-action-undo_no_show"));
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith(reopened));
    expect(api.post).toHaveBeenCalledWith("/producers/me/product-orders/o-1/undo-no-show", {});
  });

  it("a refusal is shown and the card stays as it was", async () => {
    vi.mocked(api.post).mockRejectedValue({ response: { data: { detail: "אי אפשר לבצע את הפעולה הזאת במצב הנוכחי של ההזמנה" } } });
    const onChanged = vi.fn();
    show(onChanged);
    fireEvent.click(screen.getByTestId("order-action-undo_no_show"));
    expect(await screen.findByText(/אי אפשר לבצע את הפעולה הזאת/)).toBeTruthy();
    expect(onChanged).not.toHaveBeenCalled();
  });
});
