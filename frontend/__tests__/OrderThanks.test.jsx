// @ts-check
/**
 * MEH-4867: the buyer sends the business a private thank-you from her order
 * page, and the business reads it on its order card. Real he.json.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock("@/lib/auth-context", () => ({ useOptionalAuth: () => null }));

import api from "@/lib/api";
import { OrderStatusView } from "@/app/[locale]/order/[id]/OrderStatusClient";
import OrderCard from "@/components/dashboard/orders/OrderCard";

const TOKEN = "t".repeat(43);

/** @param {Record<string, any>} over */
const order = (over) => ({
  id: "0a000000-0000-4000-8000-00000000000a",
  producer_id: "7e57a6f0-0000-4000-8000-000000000007",
  status: "handed",
  fulfilment: "pickup",
  slot_start: "2026-11-20T07:00:00Z",
  slot_end: "2026-11-20T08:00:00Z",
  items: [{ name: "חלה", qty: 2, unit_price_agorot: 2800, price_unit: "unit", price_is_estimate: false, contains_alcohol: false }],
  estimated_total_agorot: 5600,
  final_total_agorot: null,
  delivery_fee_agorot: 0,
  delivery_city: null,
  customer_name: "דנה",
  customer_phone: "972501234567",
  note: null,
  proposal: null,
  created_at: "2026-11-18T10:00:00Z",
  expires_at: null,
  producer_name: "המאפייה של רותי",
  pickup_address: null,
  phone_masked: "••••••••••67",
  pickup_code: null,
  can_cancel: false,
  can_thank: true,
  thanked: false,
  ...over,
});

const post = /** @type {import("vitest").Mock} */ (/** @type {unknown} */ (api.post));

/** @param {Record<string, any>} over */
function view(over, onChange = () => {}) {
  return (
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderStatusView order={order(over)} onChange={onChange} refOf={() => ({ token: TOKEN })} />
    </NextIntlClientProvider>
  );
}

beforeEach(() => vi.clearAllMocks());

describe("the private thank-you (MEH-4867)", () => {
  it("another button's refusal is not said beside the thank-you (MEH-4467)", async () => {
    post.mockRejectedValue({ response: { status: 409, data: { detail: "כבר אי אפשר לענות" } } });
    render(view({ answer_options: ["received", "not_received"] }));
    fireEvent.click(screen.getByTestId("order-answer-received"));
    const reason = await screen.findByText("כבר אי אפשר לענות");
    expect(screen.getByTestId("order-thanks")).not.toContainElement(reason);
  });

  it("sends the token in the body, then says it was sent and holds the focus", async () => {
    post.mockResolvedValue({ data: order({ can_thank: false, thanked: true }) });
    const onChange = vi.fn();
    const { rerender } = render(view({}, onChange));
    expect(screen.getByTestId("order-thanks").textContent).toContain("אהבתם? אפשר לשלוח תודה שרק בית העסק רואה.");
    fireEvent.click(screen.getByRole("button", { name: "לשלוח תודה" }));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(post).toHaveBeenCalledWith("/product-orders/status/thank", { token: TOKEN }, { _noAuth: true });
    rerender(view({ can_thank: false, thanked: true }, onChange));
    const sent = screen.getByRole("status");
    expect(sent.textContent).toBe("התודה נשלחה לבית העסק");
    expect(sent).toHaveFocus();
    expect(screen.queryByTestId("order-thanks-send")).toBeNull();
  });

  it("stands with the review, under one line that tells them apart", () => {
    render(view({ review_url: "https://mehamakor.co.il/he/review/x" }));
    const block = screen.getByTestId("order-thanks");
    expect(block.textContent).toContain("הביקורת שלכם עוזרת לאחרים לבחור. התודה מגיעה ישר לבית העסק, ורק הוא רואה אותה.");
    expect(within(block).getAllByRole("button").map((b) => b.textContent)).toEqual(["לכתוב ביקורת", "לשלוח תודה"]);
    expect(screen.getAllByTestId("order-write-review")).toHaveLength(1);
  });

  // «להזמין שוב» needs a line whose product still exists.
  const again = { items: [{ ...order({}).items[0], product_id: "7e57a6f0-0000-4000-8000-0000000000b1", variant_id: null, variant_name: null }] };
  const filled = (/** @type {HTMLElement} */ b) => /(^|\s)bg-action-primary(\s|$)/.test(b.className);

  it.each([
    ["with a review", { review_url: "https://mehamakor.co.il/he/review/x" }, ["order-write-review"], true],
    ["without one", {}, ["order-again"], false],
  ])("one filled button %s; «להזמין שוב» joins the thank-you only under a review", (_name, over, expected, joined) => {
    render(view({ ...again, ...over }));
    const orderAgain = screen.getByTestId("order-again");
    expect(screen.getByTestId("order-thanks").contains(orderAgain)).toBe(joined);
    expect(screen.getAllByTestId("order-again")).toHaveLength(1);
    const row = [...new Set([...within(screen.getByTestId("order-thanks")).getAllByRole("button"), orderAgain])];
    expect(row.filter(filled).map((b) => b.dataset.testid)).toEqual(expected);
  });

  it("keeps the review button once the thank-you was sent", () => {
    render(view({ review_url: "https://mehamakor.co.il/he/review/x", can_thank: false, thanked: true }));
    expect(screen.getByTestId("order-thanks-sent")).toBeTruthy();
    expect(screen.getAllByTestId("order-write-review")).toHaveLength(1);
  });

  it("on a later visit says it was sent and leaves the focus alone", () => {
    render(view({ can_thank: false, thanked: true }));
    expect(screen.getByTestId("order-thanks-sent")).not.toHaveFocus();
  });

  it("draws nothing when the order cannot be thanked", () => {
    render(view({ status: "confirmed", can_thank: false }));
    expect(screen.queryByTestId("order-thanks")).toBeNull();
    expect(screen.queryByTestId("order-thanks-sent")).toBeNull();
  });

  it("keeps the button after a failed send and says so beside it", async () => {
    post.mockRejectedValue(new Error("network"));
    render(view({}));
    fireEvent.click(screen.getByTestId("order-thanks-send"));
    await waitFor(() => expect(post).toHaveBeenCalled());
    expect(await screen.findByTestId("order-thanks-send")).toBeTruthy();
    // One message, inside the thank-you block and not under the item list.
    const [message, ...more] = await screen.findAllByText(he.order_status.failed);
    expect(more).toEqual([]);
    expect(screen.getByTestId("order-thanks").contains(message)).toBe(true);
    expect(screen.queryByTestId("order-thanks-sent")).toBeNull();
  });

  it.each([["2026-11-20T09:00:00Z", true], [null, false]])("the owner's card: thanked_at %s", (thankedAt, shown) => {
    render(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrderCard order={order({ thanked_at: thankedAt, place_label: null, age_declared: false, has_estimate: false, paid_at: null })} onChanged={() => {}} />
      </NextIntlClientProvider>,
    );
    expect(screen.queryByTestId("order-thanked")?.textContent ?? null).toBe(shown ? "שלחו לכם תודה" : null);
  });
});
