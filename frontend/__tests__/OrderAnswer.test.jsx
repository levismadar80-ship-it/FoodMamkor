// @ts-check
/**
 * MEH-3180: the buyer says how her order ended, on her order page, and the
 * business reads that she says she came. Rendered with the real he.json.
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
import { statusView } from "@/lib/buyer-order";

const TOKEN = "t".repeat(43);
const NO_SHOW = ["received", "came"];
const AFTER = ["received", "not_received", "paid_more"];

/** @param {Record<string, any>} over */
const order = (over) => ({
  id: "0a000000-0000-4000-8000-00000000000a",
  producer_id: "7e57a6f0-0000-4000-8000-000000000007",
  status: "no_show",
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
  answer_options: [],
  buyer_answer: null,
  ...over,
});

const post = /** @type {import("vitest").Mock} */ (/** @type {unknown} */ (api.post));

/** @param {Record<string, any>} over */
function show(over, onChange = () => {}) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderStatusView order={order(over)} onChange={onChange} refOf={() => ({ token: TOKEN })} />
    </NextIntlClientProvider>,
  );
}
const buttons = () => within(screen.getByTestId("order-answer")).getAllByRole("button").map((b) => b.textContent);

beforeEach(() => vi.clearAllMocks());

describe("the question on the order page", () => {
  it("nothing to ask: nothing on the page", () => {
    show({ status: "handed" });
    expect(screen.queryByTestId("order-answer")).toBeNull();
    expect(screen.queryByTestId("order-answer-said")).toBeNull();
  });

  it("marked «לא הגיע»: both ways to say she came, and that the business will see it", () => {
    show({ answer_options: NO_SHOW });
    expect(buttons()).toEqual(["הגעתי וקיבלתי את ההזמנה", "הגעתי, אבל לא קיבלתי את ההזמנה"]);
    expect(screen.queryByText("בית העסק לא רואה את התשובה.")).toBeNull();
    expect(screen.getByText("בית העסק יראה שכתבתם שהגעתם.")).toBeTruthy();
  });

  it("MEH-4467: a delivery marked «לא הגיע» does not ask whether she came", () => {
    show({ fulfilment: "delivery", answer_options: NO_SHOW });
    expect(screen.getByText("קיבלתם את ההזמנה? אפשר לעדכן את מהמקור:")).toBeInTheDocument();
    expect(buttons()).toEqual(["כן, קיבלתי", "הייתי בכתובת, אבל לא קיבלתי את ההזמנה"]);
    expect(screen.getByTestId("order-answer").textContent).not.toMatch(/הגעת/);
    expect(statusView(order({ fulfilment: "delivery", answer_options: NO_SHOW })).headline).toBe("no_show");
  });

  it("after its time: the three answers, private from the business", () => {
    show({ status: "handed", answer_options: AFTER });
    expect(buttons()).toEqual(["כן, קיבלתי", "לא קיבלתי", "קיבלתי, ושילמתי יותר מהסכום שבהזמנה"]);
    expect(screen.getByText("בית העסק לא רואה את התשובה.")).toBeTruthy();
  });

  it("cancelled by the business: one answer, under its own question", () => {
    show({ status: "cancelled", answer_options: ["received"] });
    expect(screen.getByText("בית העסק ביטל את ההזמנה. קיבלתם אותה בכל זאת?")).toBeTruthy();
    expect(buttons()).toEqual(["כן, קיבלתי"]);
  });
});

describe("answering", () => {
  it("sends the token and the answer, and shows what was written down", async () => {
    post.mockResolvedValue({ data: order({ answer_options: NO_SHOW, buyer_answer: "came" }) });
    const onChange = vi.fn();
    show({ answer_options: NO_SHOW }, onChange);
    fireEvent.click(screen.getByTestId("order-answer-came"));
    expect(post).toHaveBeenCalledWith("/product-orders/status/report", { token: TOKEN, answer: "came" }, { _noAuth: true });
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    expect(onChange.mock.calls[0]?.[0].buyer_answer).toBe("came");
  });

  it.each([
    ["no_show", NO_SHOW, "came", /ההזמנה הזאת לא תמנע מכם להזמין באתר/],
    ["no_show", NO_SHOW, "received", /ההזמנה הזאת לא תמנע מכם להזמין באתר/],
    ["no_show", NO_SHOW, "not_received", /רשמנו שלא קיבלתם/],
    ["handed", AFTER, "received", /תודה, רשמנו שקיבלתם/],
    ["handed", AFTER, "paid_more", /רשמנו ששילמתם יותר/],
  ])("%s %s %s: says back what she said", (status, options, answer, text) => {
    show({ status, answer_options: options, buyer_answer: answer });
    expect(screen.getByTestId("order-answer-said").textContent).toMatch(text);
    expect(screen.queryByTestId("order-answer")).toBeNull();
  });

  it("«לשנות את התשובה» opens the question again, and a new answer closes it", async () => {
    post.mockResolvedValue({ data: order({ status: "handed", answer_options: AFTER, buyer_answer: "received" }) });
    show({ status: "handed", answer_options: AFTER, buyer_answer: "not_received" });
    fireEvent.click(screen.getByTestId("order-answer-change"));
    expect(screen.queryByTestId("order-answer-said")).toBeNull();
    fireEvent.click(screen.getByTestId("order-answer-received"));
    expect(await screen.findByTestId("order-answer-said")).toBeTruthy();
  });

  it("a single possible answer already given has nothing to change to", () => {
    show({ status: "cancelled", answer_options: ["received"], buyer_answer: "received" });
    expect(screen.queryByTestId("order-answer-change")).toBeNull();
  });

  it("a refusal shows the server's reason and keeps the question open", async () => {
    const detail = "אי אפשר לענות על ההזמנה הזאת כרגע";
    post.mockRejectedValue({ response: { status: 409, data: { detail } } });
    show({ status: "handed", answer_options: AFTER });
    fireEvent.click(screen.getByTestId("order-answer-received"));
    const reason = await screen.findByText(detail);
    expect(screen.getByTestId("order-answer")).toBeTruthy();
    // Under the buttons, not at the foot of the page where nobody saw it.
    expect(reason.compareDocumentPosition(screen.getByTestId("order-lines"))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("a refused «מתאים לי» is told under the proposal, once", async () => {
    post.mockRejectedValue({ response: { status: 500 } });
    const proposal = { slot_start: "2026-11-20T09:00:00Z", slot_end: "2026-11-20T10:00:00Z", total_agorot: null };
    show({ status: "change_proposed", proposal });
    fireEvent.click(screen.getByTestId("order-accept"));
    const reason = await screen.findByText(he.order_status.failed);
    expect(screen.getByTestId("order-proposal").compareDocumentPosition(reason)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(reason.compareDocumentPosition(screen.getByTestId("order-lines"))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });
});

describe("the business's order card", () => {
  /** @param {boolean} came @param {object} [more] */
  const card = (came, more = {}) =>
    render(
      <NextIntlClientProvider locale="he" messages={he}>
        <OrderCard order={order({ buyer_says_came: came, ...more })} onChanged={() => {}} />
      </NextIntlClientProvider>,
    );

  it("says that the customer wrote they came, and what to do about a mistake", () => {
    card(true);
    expect(screen.getByTestId("order-buyer-says-came").textContent).toMatch(/הלקוח עדכן שהגיע.*אפשר לבטל אותו/);
  });

  it("on a delivery nobody «came»: she was at the address", () => {
    card(true, { fulfilment: "delivery" });
    expect(screen.getByTestId("order-buyer-says-came").textContent).toMatch(/לא נכון/);
  });

  it("says nothing otherwise", () => {
    card(false);
    expect(screen.queryByTestId("order-buyer-says-came")).toBeNull();
  });
});
