// @ts-check
// MEH-4008: the seller's number sits behind «פרטי המוכר». Closed: the number is
// not in the visible text, «not a party» is. Open: the full seller line and
// the law line. The same control on the order page, after the order.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));

import api from "@/lib/api";
import NotAPartyLine from "@/components/public/NotAPartyLine";
import SellerDetails from "@/components/public/SellerDetails";
import { loadBagSeller, loadGroupBuySeller, loadOrderSeller, loadSignupSeller } from "@/lib/seller-details";
import BusinessIdField from "@/components/dashboard/orders/BusinessIdField";
import { OrderStatusView } from "@/app/[locale]/order/[id]/OrderStatusClient";

const NUMBER = "512345679";
const NOT_A_PARTY = "מהמקור לא המוכרת ולא צד לעסקה.";
const LAW = "לפי חוק הגנת הצרכן, מי שמוכר מרחוק מציג לפני ההזמנה, בין השאר, את שמו ואת מספר העוסק שלו.";

/** @param {any} node */
const wrap = (node) => render(<NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">{node}</NextIntlClientProvider>);

/** The text a reader sees: everything outside a `hidden` subtree. */
function visibleText(/** @type {Element} */ root) {
  const clone = /** @type {Element} */ (root.cloneNode(true));
  clone.querySelectorAll("[hidden]").forEach((el) => el.remove());
  return clone.textContent ?? "";
}

describe("SellerDetails", () => {
  it("closed: «not a party» and the link are in view, the number is not", () => {
    wrap(<SellerDetails name="המאפייה של רותי" number={NUMBER} city="רחובות" />);
    const box = screen.getByTestId("order-sheet-seller");
    const toggle = screen.getByTestId("order-sheet-seller-toggle");
    expect(visibleText(box)).toContain(NOT_A_PARTY);
    expect(toggle.textContent).toBe("פרטי המוכר");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(visibleText(box)).not.toContain(NUMBER);
    expect(screen.getByTestId("order-sheet-seller-details")).not.toBeVisible();
  });

  // MEH-4467: the address the owner typed for these details, with the city once.
  it.each([
    ["הרצל 5", "רחובות", "הרצל 5, רחובות"],
    ["הרצל 5, רחובות", "רחובות", "הרצל 5, רחובות"],
    ["דרך חיפה 5", "חיפה", "דרך חיפה 5, חיפה"],
    ["הרצל 5", null, "הרצל 5"],
    [null, "רחובות", "רחובות"],
  ])("address %s in %s reads «%s»", (address, city, line) => {
    wrap(<SellerDetails name="המאפייה של רותי" number={NUMBER} city={city} address={address} />);
    fireEvent.click(screen.getByTestId("order-sheet-seller-toggle"));
    expect(screen.getByText(line)).toBeVisible();
  });

  it("open: the full seller line and the law line; closing hides them again", () => {
    wrap(<SellerDetails name="המאפייה של רותי" number={NUMBER} city="רחובות" />);
    fireEvent.click(screen.getByTestId("order-sheet-seller-toggle"));
    const details = screen.getByTestId("order-sheet-seller-details");
    expect(details).toBeVisible();
    expect(screen.getByTestId("order-sheet-seller-toggle").getAttribute("aria-expanded")).toBe("true");
    expect(details.textContent).toBe(`המוכר: המאפייה של רותימס׳ עוסק ${NUMBER}רחובות${LAW}${he.directory.seller.law_source} (${he.a11y.new_window})`);
    fireEvent.click(screen.getByTestId("order-sheet-seller-toggle"));
    expect(details).not.toBeVisible();
  });

  it("no city: the line ends after the number", () => {
    wrap(<SellerDetails name="המאפייה של רותי" number={NUMBER} city=" " />);
    fireEvent.click(screen.getByTestId("order-sheet-seller-toggle"));
    expect(screen.getByTestId("order-sheet-seller-details").firstElementChild?.textContent).toBe(
      `המוכר: המאפייה של רותימס׳ עוסק ${NUMBER}`,
    );
  });

  it("no number yet (owner's preview): the same link, and «עוד לא הוזן» when open", () => {
    wrap(<SellerDetails name="מאפייה" number="" city="חיפה" />);
    expect(screen.getByTestId("order-sheet-seller-toggle").textContent).toBe("פרטי המוכר");
    fireEvent.click(screen.getByTestId("order-sheet-seller-toggle"));
    expect(screen.getByTestId("order-sheet-seller-details").firstElementChild?.textContent).toBe(
      "המוכר: מאפייהמס׳ עוסק: עוד לא הוזןחיפה",
    );
  });
});

const HOUR_MS = 60 * 60 * 1000; // eslint-disable-line no-magic-numbers -- an hour from now

/** @param {Record<string, any>} over */
function order(over) {
  const start = new Date(Date.now() + HOUR_MS).toISOString();
  return {
    id: "o-1", producer_id: "p-1", status: "confirmed", fulfilment: "pickup",
    slot_start: start, slot_end: start, items: [], estimated_total_agorot: 0, final_total_agorot: null,
    delivery_fee_agorot: 0, customer_name: "נועה", note: null, proposal: null, expires_at: null,
    producer_name: "המאפייה", pickup_address: null, pickup_code: null, can_cancel: false, phone_masked: "05•••67",
    ...over,
  };
}

describe("the buyer's order page", () => {
  it("carries «פרטי המוכר» with the number behind it", () => {
    wrap(<OrderStatusView order={order({ seller_id_number: NUMBER })} onChange={() => {}} refOf={() => ({})} />);
    const box = screen.getByTestId("order-seller");
    expect(screen.getByText(new RegExp(NUMBER))).not.toBeVisible();
    fireEvent.click(within(box).getByText("פרטי המוכר"));
    expect(screen.getByText(new RegExp(NUMBER))).toBeVisible();
    expect(box.textContent).toContain(`המוכר: המאפייהמס׳ עוסק ${NUMBER}`);
  });

  it.each([
    ["הרצל 5", "הרצל 5, רחובות"],
    [null, "רחובות"],
  ])("with the address %s says «%s», like the order form", (address, line) => {
    wrap(<OrderStatusView order={order({ seller_id_number: NUMBER, seller_city: "רחובות", seller_address: address })} onChange={() => {}} refOf={() => ({})} />);
    const box = screen.getByTestId("order-seller");
    fireEvent.click(within(box).getByText("פרטי המוכר"));
    expect(within(box).getByText(line)).toBeVisible();
  });

  it("an order with no number on file shows no seller block", () => {
    wrap(<OrderStatusView order={order({ seller_id_number: null })} onChange={() => {}} refOf={() => ({})} />);
    expect(screen.queryByTestId("order-seller")).toBeNull();
  });
});

describe("the dashboard's business number field", () => {
  it("its «?» explains the law and where buyers see the number", () => {
    wrap(<BusinessIdField value="" onChange={() => {}} />);
    fireEvent.click(screen.getByTestId("order-help-business_id_number"));
    expect(document.body.textContent).toContain("חוק הגנת הצרכן (סעיף 14ג)");
    expect(document.body.textContent).toContain("בחנות שלכם המספר לא מופיע.");
    expect(screen.getByTestId("orders-business-id")).toBeTruthy();
  });
});

// MEH-4467: a group buy, a rescue bag and a paid sign-up read the details when
// «פרטי המוכר» is opened, never before.
describe("SellerDetails that load on opening", () => {
  const get = /** @type {import("vitest").Mock} */ (api.get);
  beforeEach(() => get.mockReset());
  const bag = () => wrap(<NotAPartyLine name="מאפיית שקד" loadSeller={() => loadBagSeller("b1")} testId="line" />);
  const details = () => screen.getByTestId("line-details");

  it("asks for nothing until it is opened, once, and then shows the seller and the law", async () => {
    get.mockResolvedValue({ data: { name: "מאפיית שקד", number: NUMBER, city: "רחובות" } });
    bag();
    expect(visibleText(screen.getByTestId("line"))).toBe("העסקה היא מול מאפיית שקד, לא מול מהמקור.פרטי המוכר");
    expect(get).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("line-toggle"));
    await waitFor(() => expect(details().textContent).toContain(`המוכר: מאפיית שקדמס׳ עוסק ${NUMBER}רחובות${LAW}`));
    fireEvent.click(screen.getByTestId("line-toggle"));
    fireEvent.click(screen.getByTestId("line-toggle"));
    expect(get.mock.calls).toEqual([["/rescue/offers/b1/seller"]]);
  });

  it("a seller with no number yet: the name and the city, and no word about the number or the law", async () => {
    get.mockResolvedValue({ data: { name: "מאפיית שקד", number: null, city: "רחובות" } });
    bag();
    fireEvent.click(screen.getByTestId("line-toggle"));
    await waitFor(() => expect(details().textContent).toBe("המוכר: מאפיית שקדרחובות"));
  });

  it("a failed read says so and offers another try, which fills the panel", async () => {
    get.mockRejectedValueOnce(new Error("offline"));
    bag();
    fireEvent.click(screen.getByTestId("line-toggle"));
    const retry = await screen.findByTestId("line-error-retry");
    expect(details().textContent).toContain(he.directory.seller.failed);
    get.mockResolvedValue({ data: { name: "מאפיית שקד", number: NUMBER, city: null } });
    fireEvent.click(retry);
    await waitFor(() => expect(details().textContent).toContain(NUMBER));
    expect(screen.queryByTestId("line-error")).toBeNull();
  });

  // What the order form does: one instance per business (`key`), so a slow
  // answer about the last business never fills the next one's panel.
  it("another business while a read is on its way: the late answer is dropped", async () => {
    let answerFirst = (/** @type {unknown} */ _value) => {};
    get.mockReturnValueOnce(new Promise((resolve) => { answerFirst = resolve; }));
    const form = (/** @type {string} */ id) => (
      <NextIntlClientProvider locale="he" messages={he}>
        <SellerDetails key={id} load={() => loadOrderSeller(id)} testId="line" />
      </NextIntlClientProvider>
    );
    const { rerender } = render(form("p1"));
    fireEvent.click(screen.getByTestId("line-toggle"));
    rerender(form("p2"));
    get.mockResolvedValueOnce({ data: { name: "חוות הדס", number: null, city: null } });
    fireEvent.click(screen.getByTestId("line-toggle"));
    await waitFor(() => expect(details().textContent).toBe("המוכר: חוות הדס"));
    await act(async () => answerFirst({ data: { name: "מאפיית שקד", number: NUMBER, city: null } }));
    expect(details().textContent).toBe("המוכר: חוות הדס");
    expect(get.mock.calls.flat()).toEqual(["/producers/p1/seller", "/producers/p2/seller"]);
  });

  it("each kind of sale reads its own address", async () => {
    get.mockResolvedValue({ data: { name: "א", number: null, city: null } });
    await Promise.all([loadGroupBuySeller("g"), loadSignupSeller("events", "e"), loadSignupSeller("experiences", "x")]);
    expect(get.mock.calls.flat()).toEqual(["/group-buys/g/seller", "/events/e/seller", "/experiences/x/seller"]);
  });

  it("nothing for sale here: the sentence alone", () => {
    wrap(<NotAPartyLine name="מאפיית שקד" testId="line" />);
    expect(screen.queryByTestId("line-toggle")).toBeNull();
  });
});
