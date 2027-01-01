/**
 * MEH-4821 — «הצעת שינוי ללקוח» with no other open time: the list held only
 * «בלי שינוי במועד», and the sum was marked optional though nothing else could
 * be proposed. And «למה לדחות את ההזמנה?» was asked twice, title and label.
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import { DeclineDialog, ProposeDialog } from "@/components/dashboard/orders/OrderDialogs";

const words = he.dashboard.producer.orders.actions;
const order = { id: "o-1", status: "requested", fulfilment: "pickup", items: [] };
const SLOT = { fulfilment: "pickup", start: "2030-01-07T08:00:00Z", end: "2030-01-07T09:00:00Z" };
const show = (node) => render(<NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">{node}</NextIntlClientProvider>);
const propose = (slots) => show(<ProposeDialog order={order} slots={slots} onClose={vi.fn()} onDone={vi.fn()} />);

describe("ProposeDialog", () => {
  it("0 other times: no list, and the sum is required", () => {
    propose([{ ...SLOT, fulfilment: "delivery" }]);
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.getByTestId("order-propose-total").required).toBe(true);
    fireEvent.submit(screen.getByTestId("order-propose-dialog"));
    expect(screen.getByText(words.price_needed)).toBeTruthy();
  });

  it("1 other time: the list, and the sum stays optional", () => {
    propose([SLOT]);
    expect(screen.getByRole("combobox").options).toHaveLength(2);
    expect(screen.getByTestId("order-propose-total").required).toBe(false);
  });

  it("times that failed to load are not «no times»", () => {
    propose(null);
    expect(screen.getByTestId("order-propose-slots-error")).toBeTruthy();
    expect(screen.getByTestId("order-propose-total").required).toBe(false);
  });
});

describe("DeclineDialog", () => {
  it("asks its question once, and the list is still named by it", () => {
    show(<DeclineDialog order={order} onClose={vi.fn()} onDone={vi.fn()} />);
    expect(screen.getAllByText(words.decline_title)).toHaveLength(1);
    expect(screen.getByRole("combobox", { name: words.decline_title })).toBeTruthy();
  });
});
