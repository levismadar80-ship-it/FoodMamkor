/**
 * MEH-4125 — «לשנות את ההזמנה»: an order still waiting for the business can be
 * cancelled and reopened on the business page with the same lines in the cart
 * (Uber Eats: cancel and order again before the store accepts). Cells: the
 * button per status × can_cancel × lines (some / all gone), the dialog closed /
 * open, «חזרה», the confirm (one cancel, then the hand-off), and a refused cancel.
 */
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const { push, cancel, stop, auth } = vi.hoisted(() => ({ push: vi.fn(), cancel: vi.fn(), stop: vi.fn(), auth: { user: null } }));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ push }), getPathname: ({ href }) => href, Link: ({ children }) => children }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("@/lib/buyer-order", async (actual) => ({ ...(await actual()), cancelOrder: (ref) => cancel(ref) }));
vi.mock("@/lib/order-repeat", async (actual) => ({ ...(await actual()), stopRepeatAsBuyer: (ref) => stop(ref) }));
vi.mock("@/lib/auth-context", async (actual) => ({ ...(await actual()), useOptionalAuth: () => auth }));

import { OrderStatusView } from "@/app/[locale]/order/[id]/OrderStatusClient";
import { canChangeOrder, takeOrderAgain } from "@/lib/order-again";
import { forgetRepeat, opensRepeating } from "@/lib/repeat-mark";
import { shown } from "./helpers/shown-text";

const SHOP = "1a000000-0000-4000-8000-000000000001";
const BREAD = "2b000000-0000-4000-8000-000000000002";
const breadLine = { product_id: BREAD, variant_id: null, name: "חלה", variant_name: null, qty: 2 };
const goneLine = { product_id: null, variant_id: null, name: "עוגה", variant_name: null, qty: 1 };

const order = (over) => ({
  id: "0a000000-0000-4000-8000-00000000000a",
  producer_id: SHOP,
  status: "pending",
  fulfilment: "pickup",
  slot_start: "2026-12-04T07:00:00Z",
  slot_end: "2026-12-04T08:00:00Z",
  items: [breadLine],
  estimated_total_agorot: 5600,
  final_total_agorot: null,
  delivery_fee_agorot: 0,
  proposal: null,
  expires_at: null,
  producer_name: "המאפייה של רותי",
  pickup_address: null,
  pickup_code: null,
  can_cancel: true,
  review_url: null,
  ...over,
});

const REF = { token: "t".repeat(43) };
const onChange = vi.fn();
const show = (over) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderStatusView order={order(over)} onChange={onChange} refOf={() => REF} />
    </NextIntlClientProvider>,
  );
const T = he.order_status;
const confirm = () => act(async () => fireEvent.click(screen.getByTestId("order-change-confirm")));
const stash = () => sessionStorage.getItem("meh_order_again");

beforeEach(() => {
  sessionStorage.clear();
  vi.clearAllMocks();
  forgetRepeat();
  auth.user = null;
});

describe("the «לשנות את ההזמנה» button", () => {
  it("pending, cancellable: shown, before «לבטל את ההזמנה»", () => {
    show({});
    const change = screen.getByTestId("order-change");
    expect(change.textContent).toBe(T.change);
    expect(change.compareDocumentPosition(screen.getByTestId("order-cancel")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each(["change_proposed", "confirmed", "ready", "handed", "cancelled", "declined", "expired", "no_show"])(
    "%s: not shown",
    (status) => {
      show({ status });
      expect(screen.queryByTestId("order-change")).toBeNull();
    },
  );

  it("past the cutoff (the server says it cannot be cancelled): not shown", () => {
    show({ can_cancel: false });
    expect(screen.queryByTestId("order-change")).toBeNull();
  });

  it("every product was deleted since: not shown; one of two left: shown", () => {
    expect(canChangeOrder(order({ items: [goneLine] }))).toBe(false);
    expect(canChangeOrder(order({ items: [goneLine, breadLine] }))).toBe(true);
  });

  it.each([
    ["no lines", []],
    ["one line, deleted", [goneLine]],
  ])("rendered with %s: not shown, «לבטל» still is", (_, items) => {
    show({ items });
    expect(screen.queryByTestId("order-change")).toBeNull();
    expect(screen.getByTestId("order-cancel")).toBeTruthy();
  });
});

describe("the dialog", () => {
  it("closed until asked; open it says what happens; «חזרה» closes with no request", () => {
    show({});
    expect(screen.queryByTestId("order-change-dialog")).toBeNull();
    fireEvent.click(screen.getByTestId("order-change"));
    const dialog = screen.getByTestId("order-change-dialog");
    expect(dialog.textContent).toContain(T.change_confirm);
    expect(dialog.textContent).toContain(T.change_body);
    fireEvent.click(screen.getByText(T.back));
    expect(screen.queryByTestId("order-change-dialog")).toBeNull();
    expect(cancel).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it("confirm: one cancel with the page's ref, then the lines go to the business page", async () => {
    cancel.mockResolvedValue(order({ status: "cancelled", can_cancel: false }));
    show({});
    fireEvent.click(screen.getByTestId("order-change"));
    await confirm();
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledWith(REF);
    expect(push).toHaveBeenCalledWith(`/producer/${SHOP}`);
    const stash = takeOrderAgain(SHOP);
    expect(stash?.lines).toEqual([{ key: BREAD, qty: 2, name: "חלה" }]);
    expect(stash?.reason).toBe("change");
  });

  it("confirm: the page learns the order is cancelled, and the dialog stays busy (Esc does not close it) while the menu opens", async () => {
    const cancelled = order({ status: "cancelled", can_cancel: false });
    cancel.mockResolvedValue(cancelled);
    show({});
    fireEvent.click(screen.getByTestId("order-change"));
    await confirm();
    expect(onChange).toHaveBeenCalledWith(cancelled);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    fireEvent.click(screen.getByText(T.back));
    expect(screen.getByTestId("order-change-dialog")).toBeTruthy();
  });

  it("storage unavailable (private mode): no cancel, the dialog says why, the order stays", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    try {
      show({});
      fireEvent.click(screen.getByTestId("order-change"));
      await confirm();
      expect(cancel).not.toHaveBeenCalled();
      expect(push).not.toHaveBeenCalled();
      expect(screen.getByTestId("order-change-dialog").textContent).toContain(T.change_no_storage);
    } finally {
      setItem.mockRestore();
    }
  });

  it("a refused cancel: the reason in the dialog, nothing stashed, no navigation", async () => {
    cancel.mockRejectedValue({ response: { data: { detail: "כבר אי אפשר לבטל" } } });
    show({});
    fireEvent.click(screen.getByTestId("order-change"));
    await confirm();
    expect(screen.getByTestId("order-change-dialog").textContent).toContain("כבר אי אפשר לבטל");
    expect(push).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
    expect(stash()).toBeNull();
  });

  it("many lines, one deleted: every line is handed over, the deleted one by name only", async () => {
    const jam = { product_id: "3c000000-0000-4000-8000-000000000003", variant_id: null, name: "ריבה", variant_name: null, qty: 1 };
    cancel.mockResolvedValue(order({ status: "cancelled", can_cancel: false }));
    show({ items: [breadLine, goneLine, jam] });
    fireEvent.click(screen.getByTestId("order-change"));
    await confirm();
    expect(takeOrderAgain(SHOP)?.lines).toEqual([
      { key: BREAD, qty: 2, name: "חלה" },
      { key: null, qty: 1, name: "עוגה" },
      { key: jam.product_id, qty: 1, name: "ריבה" },
    ]);
  });

  it("a double tap sends one cancel; while it runs the dialog cannot be closed", async () => {
    /** @type {(v: any) => void} */ let finish = () => {};
    cancel.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    show({});
    fireEvent.click(screen.getByTestId("order-change"));
    const confirm = screen.getByTestId("order-change-confirm");
    await act(async () => {
      fireEvent.click(confirm);
      fireEvent.click(confirm);
    });
    expect(cancel).toHaveBeenCalledTimes(1);
    // MEH-4332 review: the second tap must not clear what the first one stashed.
    expect(stash()).not.toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(screen.getByText(T.back));
    expect(screen.getByTestId("order-change-dialog")).toBeTruthy();
    await act(async () => finish(order({ status: "cancelled", can_cancel: false })));
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("a refused cancel with no reason: the generic message; after «חזרה» it is not left on the page", async () => {
    cancel.mockRejectedValue(new Error("network"));
    show({});
    fireEvent.click(screen.getByTestId("order-change"));
    await confirm();
    expect(screen.getByTestId("order-change-dialog").textContent).toContain(T.failed);
    fireEvent.click(screen.getByText(T.back));
    expect(screen.queryByTestId("order-change-dialog")).toBeNull();
    expect(screen.queryByText(T.failed)).toBeNull();
  });

  it("the cancel went through but the hand-off failed: the page shows the order as cancelled", async () => {
    const changed = vi.fn();
    cancel.mockResolvedValue(order({ status: "cancelled", can_cancel: false }));
    push.mockImplementationOnce(() => { throw new Error("nav"); });
    render(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrderStatusView order={order({})} onChange={changed} refOf={() => REF} />
      </NextIntlClientProvider>,
    );
    fireEvent.click(screen.getByTestId("order-change"));
    await confirm();
    expect(changed).toHaveBeenCalledWith(expect.objectContaining({ status: "cancelled" }));
    expect(screen.queryByText(T.failed)).toBeNull();
  });
});

describe("an order of a weekly repeat (MEH-4467)", () => {
  const cancelled = order({ status: "cancelled", can_cancel: false, repeat: "active" });
  /** The page around the view: it holds the order the server last returned. */
  function Page() {
    const [now, setNow] = useState(order({ repeat: "active" }));
    return (
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrderStatusView order={now} onChange={setNow} refOf={() => REF} />
      </NextIntlClientProvider>
    );
  }
  const openWeekly = () => {
    render(<Page />);
    fireEvent.click(screen.getByTestId("order-change"));
    fireEvent.click(screen.getByLabelText(T.change_weekly, { exact: false }));
  };

  it.each([null, "stopped"])("repeat %s: no question", (repeat) => {
    show({ repeat });
    fireEvent.click(screen.getByTestId("order-change"));
    expect(screen.queryByTestId("order-change-scope")).toBeNull();
  });

  it("asks, with «this order only» picked; confirming leaves the repeat alone", async () => {
    cancel.mockResolvedValue(cancelled);
    render(<Page />);
    fireEvent.click(screen.getByTestId("order-change"));
    expect(/** @type {any} */ (document.getElementById("order-change-once")).checked).toBe(true);
    await confirm();
    expect(stop).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledTimes(1);
    takeOrderAgain(SHOP);
    expect(opensRepeating(SHOP)).toBe(false);
  });

  it("the coming weeks too: cancel, then stop, then the new order opens with the repeat ticked", async () => {
    cancel.mockResolvedValue(cancelled);
    stop.mockResolvedValue({ ...cancelled, repeat: "stopped" });
    openWeekly();
    await confirm();
    expect(cancel.mock.invocationCallOrder[0]).toBeLessThan(stop.mock.invocationCallOrder[0]);
    expect(stop).toHaveBeenCalledWith(REF);
    expect(push).toHaveBeenCalledTimes(1);
    // Nothing failed, so the dialog never turned into the «try again» one.
    expect(screen.getByTestId("order-change-confirm").textContent).toContain(T.change_go);
    expect(screen.getByTestId("order-change-confirm").className).toContain("bg-danger-600"); // it cancels the order (MEH-4821)
    expect(takeOrderAgain(SHOP)?.reason).toBe("change");
    expect(opensRepeating(SHOP)).toBe(true);
    expect(opensRepeating("another")).toBe(false);
  });

  it("a refused cancel leaves the repeat as it was", async () => {
    cancel.mockRejectedValue(new Error("network"));
    openWeekly();
    await confirm();
    expect(stop).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

  it("a failed stop says so and does not go on; the second try only stops", async () => {
    cancel.mockResolvedValue(cancelled);
    stop.mockRejectedValueOnce(new Error("network")).mockResolvedValue({ ...cancelled, repeat: "stopped" });
    openWeekly();
    await confirm();
    expect(screen.getByTestId("order-change-dialog").textContent).toContain(T.change_repeat_failed);
    expect(screen.getByRole("heading", { name: T.change_repeat_failed_title })).toBeInTheDocument();
    expect(screen.queryByTestId("order-change-scope")).toBeNull();
    expect(screen.getByTestId("order-change-confirm").textContent).toBe(he.error.retry);
    expect(screen.getByTestId("order-change-confirm").className).not.toContain("bg-danger-600");
    expect(push).not.toHaveBeenCalled();
    expect(stash()).not.toContain("repeat");
    await confirm();
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(stop).toHaveBeenCalledTimes(2);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("closing the window after a failed stop goes to the headline, which says the order is cancelled (MEH-4467)", async () => {
    cancel.mockResolvedValue(cancelled);
    stop.mockRejectedValueOnce(new Error("network"));
    openWeekly();
    await confirm();
    const headline = screen.getByTestId("order-headline-focus");
    expect(headline).not.toHaveFocus(); // the window is still open
    fireEvent.keyDown(screen.getByTestId("order-change-dialog"), { key: "Escape" });
    await waitFor(() => expect(headline).toHaveFocus());
    expect(screen.queryByTestId("order-change-dialog")).toBeNull();
  });

  it("signed out: the second choice says a login is needed for a new repeat", () => {
    openWeekly();
    expect(screen.getByTestId("order-change-scope").textContent).toContain(T.change_weekly_hint_guest);
  });

  it("signed in: it says the new order replaces the repeat", () => {
    auth.user = { id: "u1" };
    openWeekly();
    expect(screen.getByTestId("order-change-scope").textContent).toContain(shown(T.change_weekly_hint));
  });
});
