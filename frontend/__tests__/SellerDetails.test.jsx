// @ts-check
// MEH-4008: the seller's number sits behind «פרטי המוכר». Closed: the number is
// not in the visible text, «not a party» is. Open: the full seller line and
// the law line. The same control on the order page, after the order.
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));

import SellerDetails from "@/components/public/SellerDetails";
import BusinessIdField from "@/components/dashboard/orders/BusinessIdField";
import { OrderStatusView } from "@/app/[locale]/order/[id]/OrderStatusClient";

const NUMBER = "512345678";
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

  it("open: the full seller line and the law line; closing hides them again", () => {
    wrap(<SellerDetails name="המאפייה של רותי" number={NUMBER} city="רחובות" />);
    fireEvent.click(screen.getByTestId("order-sheet-seller-toggle"));
    const details = screen.getByTestId("order-sheet-seller-details");
    expect(details).toBeVisible();
    expect(screen.getByTestId("order-sheet-seller-toggle").getAttribute("aria-expanded")).toBe("true");
    expect(details.textContent).toBe(`המוכר: המאפייה של רותי · מס׳ עוסק / ת״ז ${NUMBER} · רחובות.${LAW}${he.producer.detail.order_sheet.seller_law_source} (${he.a11y.new_window})`);
    fireEvent.click(screen.getByTestId("order-sheet-seller-toggle"));
    expect(details).not.toBeVisible();
  });

  it("no city: the line ends after the number", () => {
    wrap(<SellerDetails name="המאפייה של רותי" number={NUMBER} city=" " />);
    fireEvent.click(screen.getByTestId("order-sheet-seller-toggle"));
    expect(screen.getByTestId("order-sheet-seller-details").firstElementChild?.textContent).toBe(
      `המוכר: המאפייה של רותי · מס׳ עוסק / ת״ז ${NUMBER}.`,
    );
  });

  it("no number yet (owner's preview): the same link, and «עוד לא הוזן» when open", () => {
    wrap(<SellerDetails name="מאפייה" number="" city="חיפה" />);
    expect(screen.getByTestId("order-sheet-seller-toggle").textContent).toBe("פרטי המוכר");
    fireEvent.click(screen.getByTestId("order-sheet-seller-toggle"));
    expect(screen.getByTestId("order-sheet-seller-details").firstElementChild?.textContent).toBe(
      "המוכר: מאפייה · מס׳ עוסק / ת״ז: עוד לא הוזן · חיפה.",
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
    expect(visibleText(box)).not.toContain(NUMBER);
    fireEvent.click(screen.getByTestId("order-seller-toggle"));
    expect(screen.getByTestId("order-seller-details").textContent).toContain(`המוכר: המאפייה · מס׳ עוסק / ת״ז ${NUMBER}.`);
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
    expect(document.body.textContent).toContain("בחנות שלכם הוא לא מופיע.");
    expect(screen.getByTestId("orders-business-id")).toBeTruthy();
  });
});
