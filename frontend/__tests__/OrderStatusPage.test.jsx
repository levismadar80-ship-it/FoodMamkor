/**
 * MEH-3216 stage 5a — the buyer's status page (/order/{id}#t={token}), the
 * link every order message carries. One headline per status, the hand-over
 * line and pickup code only once committed, cancel until the cutoff, and the
 * proposal's two buttons. Rendered with the real he.json (approved copy).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));
vi.mock("next-intl/server", () => ({ getTranslations: async () => (key) => `order_status.${key}` }));
// MEH-4005: the account offer reads sign-in; null = no provider, as before.
const auth = vi.hoisted(() => ({ value: /** @type {any} */ (null) }));
vi.mock("@/lib/auth-context", () => ({ useOptionalAuth: () => auth.value, useAuth: () => ({ user: null }) }));

import { notFound } from "next/navigation";
import api from "@/lib/api";
import OrderStatusClient, { OrderStatusView } from "@/app/[locale]/order/[id]/OrderStatusClient";
import { generateMetadata } from "@/app/[locale]/order/[id]/page";
import { redactClaimPath } from "@/lib/claim-token";
import { buyerRef, statusView, tokenFromHash } from "@/lib/buyer-order";

const ID = "0a000000-0000-4000-8000-00000000000a";
const PRODUCER = "7e57a6f0-0000-4000-8000-000000000007";
const TOKEN = "t".repeat(43);

/** Whether the second test id comes after the first in the page. */
function followsInPage(first, second) {
  const at = screen.getByTestId(first).compareDocumentPosition(screen.getByTestId(second));
  return Boolean(at & Node.DOCUMENT_POSITION_FOLLOWING);
}

function order(over = {}) {
  return {
    id: ID,
    producer_id: PRODUCER,
    status: "pending",
    fulfilment: "pickup",
    slot_start: "2026-11-20T07:00:00Z",
    slot_end: "2026-11-20T08:00:00Z",
    items: [{ name: "חלה", qty: 2, unit_price_agorot: 2800, price_unit: "unit", price_is_estimate: false, contains_alcohol: false }],
    estimated_total_agorot: 5600,
    final_total_agorot: null,
    delivery_fee_agorot: 0,
    delivery_city: null,
    customer_name: "דנה",
    note: null,
    proposal: null,
    created_at: "2026-11-18T10:00:00Z",
    expires_at: "2026-11-18T18:00:00Z",
    producer_name: "המאפייה של רותי",
    pickup_address: null,
    phone_masked: "••••••••••67",
    pickup_code: null,
    can_cancel: true,
    ...over,
  };
}

const show = (o, onChange = () => {}, props = {}) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderStatusView order={o} onChange={onChange} refOf={() => ({ token: TOKEN })} {...props} />
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  auth.value = null;
});

describe("the link", () => {
  it("reads the token from #t= and ignores anything that cannot be one", () => {
    expect(tokenFromHash(`#t=${TOKEN}`)).toBe(TOKEN);
    expect(tokenFromHash("")).toBeNull();
    expect(tokenFromHash("#t=short")).toBeNull();
    expect(tokenFromHash(`#t=${"x".repeat(101)}`)).toBeNull();
  });

  it("names the order by token when there is one, else by id (logged-in owner)", () => {
    expect(buyerRef(ID, TOKEN)).toEqual({ token: TOKEN });
    expect(buyerRef(ID, null)).toEqual({ order_id: ID });
  });
});

describe("one approved headline per status", () => {
  const cases = [
    ["pending", "הבקשה נשלחה ומחכה לאישור"],
    ["confirmed", "ההזמנה אושרה"],
    ["ready", "ההזמנה מוכנה לאיסוף"],
    ["declined", "בית העסק לא יכול למלא את ההזמנה הזאת."],
    ["cancelled", "ההזמנה בוטלה"],
    ["expired", "הבקשה לא אושרה בזמן"],
    ["handed", "נמסרה. בתיאבון."],
  ];
  it.each(cases)("%s", (status, text) => {
    show(order({ status, can_cancel: false }));
    expect(screen.getByTestId("order-headline").textContent).toBe(text);
  });
});

// MEH-4467: who cancelled, and what a customer who wrote «לא מסתדר לי» is told.
describe("a cancel by the business, a pickup she can't come to", () => {
  it("says the business cancelled only when it did", () => {
    const { unmount } = show(order({ status: "cancelled", can_cancel: false, cancelled_by_business: true }));
    expect(screen.getByTestId("order-headline").textContent).toBe("בית העסק ביטל את ההזמנה");
    unmount();
    show(order({ status: "cancelled", can_cancel: false, cancelled_by_business: false }));
    expect(screen.getByTestId("order-headline").textContent).toBe("ההזמנה בוטלה");
  });

  it.each(["confirmed", "ready"])("%s, can't come: the business will call, no calendar entry", (status) => {
    show(order({ status, fulfilment: "pickup", cant_come: true }));
    expect(screen.getByTestId("order-cant-come").textContent).toBe("כתבתם שלא תוכלו להגיע, והודענו לבית העסק. לתיאום מועד אחר אפשר לפנות אליו.");
    expect(screen.queryByTestId("order-add-to-calendar")).toBeNull();
  });
});

// MEH-4467: «נגמר» on a product she ordered. 0 / 1 / many, and an older server.
describe("what ran out and came off the order", () => {
  it.each([[undefined], [[]]])("nothing removed (%s) draws nothing", (removed_items) => {
    show(order({ status: "confirmed", removed_items }));
    expect(screen.queryByTestId("order-removed-items")).toBeNull();
  });

  it("one product: its quantity and size, under the reason", () => {
    show(order({ status: "confirmed", removed_items: [{ name: "חלה", variant_name: "גדולה", qty: 2, price_unit: "unit" }] }));
    const box = screen.getByTestId("order-removed-items");
    expect(box.textContent).toContain("אזל אצל בית העסק והוסר מההזמנה:");
    expect(within(box).getAllByRole("listitem")).toHaveLength(1);
    expect(box.textContent).toMatch(/2 × .*חלה.*גדולה/);
  });

  it("many: a weighed product by its weight", () => {
    show(order({ status: "confirmed", removed_items: [
      { name: "חלה", variant_name: null, qty: 1, price_unit: "unit" },
      { name: "גבינה", variant_name: null, qty: 3, price_unit: "100g" },
    ] }));
    const items = within(screen.getByTestId("order-removed-items")).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[1].textContent).toContain("300 גרם");
  });
});

// MEH-4467: what she wrote in the form, while there is still time to fix it.
describe("her own details", () => {
  it.each(["pending", "change_proposed", "confirmed", "ready"])("%s: her name and the end of her phone; no note, no note line", (status) => {
    show(order({ status }));
    expect(screen.getByTestId("order-my-details").textContent).toMatch(/דנה.*טלפון שמסתיים ב-67/);
    expect(screen.queryByTestId("order-my-note")).toBeNull();
  });

  it("her note is shown as she wrote it", () => {
    show(order({ status: "confirmed", note: "לצלצל בכניסה ב" }));
    expect(screen.getByTestId("order-my-note").textContent).toContain("לצלצל בכניסה ב");
  });

  it.each(["handed", "cancelled", "declined", "expired", "no_show"])("%s: nothing left to fix, so nothing is shown", (status) => {
    show(order({ status, can_cancel: false, note: "לצלצל" }));
    expect(screen.queryByTestId("order-my-details")).toBeNull();
  });

  it("a custom request shows its text once, as the request itself", () => {
    show(order({ status: "confirmed", is_custom: true, guests: 20, items: [], note: "עוגה לשבת" }));
    expect(screen.queryByTestId("order-my-note")).toBeNull();
    expect(screen.getByTestId("order-custom").textContent).toContain("עוגה לשבת");
  });
});

describe("a number that asked us to stop", () => {
  it("is told that WhatsApp updates will not come, and where they are", () => {
    show(order({ whatsapp_off: true }));
    expect(screen.getByTestId("order-whatsapp-off").textContent).toBe(he.order_status.whatsapp_off);
  });

  it("nothing is said to any other buyer", () => {
    show(order({ whatsapp_off: false }));
    expect(screen.queryByTestId("order-whatsapp-off")).toBeNull();
  });
});

describe("what each status shows", () => {
  it("pending: the deadline line, the cancel button, no hand-over line, no code", () => {
    show(order());
    expect(screen.getByText(/^תקבלו הודעה כשתהיה תשובה\. אם לא תהיה עד .+, הבקשה תתבטל\.$/)).toBeTruthy();
    expect(screen.getByTestId("order-cancel")).toBeTruthy();
    expect(screen.queryByTestId("order-when")).toBeNull();
    expect(screen.queryByTestId("order-code")).toBeNull();
  });

  // 31/12 (Sapir): change and cancel are both quiet lines, one at each end of
  // the last row, under a rule; with neither there is no empty row.
  it("change and cancel share the last row as quiet lines, and no row is left when neither shows", () => {
    const { unmount } = show(
      order({ items: [{ ...order().items[0], product_id: "0b000000-0000-4000-8000-00000000000b" }] }),
    );
    const last = screen.getByTestId("order-cancel-row");
    expect(within(last).getAllByRole("button").map((b) => b.dataset.testid)).toEqual(["order-change", "order-cancel"]);
    for (const b of within(last).getAllByRole("button")) expect(b.className).toMatch(/\btext-link\b/);
    expect(last.className).toMatch(/\bborder-t\b/);
    unmount();
    show(order({ status: "handed", can_cancel: false }));
    expect(screen.queryByTestId("order-change")).toBeNull();
    expect(screen.queryByTestId("order-cancel-row")).toBeNull();
  });

  // Same bug, same page: after the order is handed over, the review button and
  // «להזמין שוב» are both on show.
  it("the review and order-again buttons sit in one spaced row, and no row is left when neither shows", () => {
    const items = [{ ...order().items[0], product_id: "0b000000-0000-4000-8000-00000000000b" }];
    const { unmount } = show(order({ status: "handed", can_cancel: false, review_url: "/review/x", items }));
    const row = screen.getByTestId("order-next");
    expect(row.contains(screen.getByTestId("order-write-review"))).toBe(true);
    expect(row.contains(screen.getByTestId("order-again"))).toBe(true);
    expect(row.className).toMatch(/\bgap-\d/);
    unmount();
    show(order());
    expect(screen.queryByTestId("order-next")).toBeNull();
  });

  // MEH-4821: a business that said no or did not answer: the way on is another one.
  it.each([
    ["declined", {}, true],
    ["expired", {}, true],
    ["expired", { lapsed_proposal: true }, false],
    ["cancelled", {}, false],
  ])("%s %o: a link to other businesses: %s", (status, extra, shown) => {
    const items = [{ ...order().items[0], product_id: "0b000000-0000-4000-8000-00000000000b" }];
    show(order({ status, can_cancel: false, items, ...extra }));
    const link = screen.queryByTestId("order-others");
    expect(Boolean(link)).toBe(shown);
    // The same business leads in green, the others come after it.
    const again = screen.getByTestId("order-again");
    expect(again.className).toContain("bg-action-primary");
    if (!link) return;
    expect(link.className).not.toContain("bg-action-primary");
    expect(again.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(link.textContent).toBe("לבתי עסק אחרים");
    expect(link.getAttribute("href")).toMatch(/\/producers$/);
    expect(screen.getByTestId("order-closed-body").textContent).toMatch(/לא חויבתם\.$/);
  });

  it("declined with nothing to order again still offers other businesses", () => {
    show(order({ status: "declined", can_cancel: false, items: [] }));
    expect(screen.getByTestId("order-others").className).toContain("bg-action-primary");
    expect(screen.queryByTestId("order-again")).toBeNull();
  });

  // MEH-3960: while she waits, the time she asked for is on the page — no
  // address and no «הוספה ליומן», since the business has not agreed to it yet.
  it("pending pickup: the time she asked for, with no address and no calendar button", () => {
    show(order({ pickup_address: "הרצל 12, רחובות" }));
    const asked = screen.getByTestId("order-requested").textContent;
    // The whole line, isolates included, so a dropped placeholder goes red.
    expect(asked).toMatch(/^ביקשתם איסוף ביום \S+ \d{1,2}\.\d{1,2}, \u206609:00–\u206010:00\u2069$/);
    expect(asked).not.toContain("הרצל");
    expect(screen.queryByTestId("order-add-to-calendar")).toBeNull();
  });

  it("pending delivery: the delivery time she asked for", () => {
    show(order({ fulfilment: "delivery" }));
    expect(screen.getByTestId("order-requested").textContent).toMatch(/^ביקשתם משלוח ב/);
  });

  // MEH-4231: and where: the point she chose, or her city. Still no street of
  // the business (pickup_address) before the yes.
  it("pending pickup at a point: the line ends with the point she chose", () => {
    show(order({ place_label: "גינת השכונה, גבעתיים", pickup_address: "הרצל 12, רחובות" }));
    const asked = screen.getByTestId("order-requested").textContent;
    expect(asked).toMatch(/09:00–\u206010:00\u2069 · \u2068גינת השכונה, גבעתיים\u2069$/);
    expect(asked).not.toContain("הרצל");
  });

  it("pending delivery: the line ends with her city", () => {
    show(order({ fulfilment: "delivery", delivery_city: "רמת גן" }));
    expect(screen.getByTestId("order-requested").textContent).toMatch(/^ביקשתם משלוח ב.* · \u2068רמת גן\u2069$/);
  });

  it("a confirmed order keeps its own line: no «·» point appended to the hand-over", () => {
    show(order({ status: "confirmed", pickup_code: "4821", place_label: "גינת השכונה, גבעתיים", pickup_address: "הרצל 12, רחובות" }));
    expect(screen.getByTestId("order-when").textContent).toContain("הרצל 12");
    expect(screen.getByTestId("order-when").textContent).not.toContain("גינת השכונה");
  });

  it.each(["confirmed", "declined", "expired", "cancelled", "change_proposed"])(
    "%s: no «ביקשתם» line",
    (status) => {
      show(order({ status, pickup_code: status === "confirmed" ? "4821" : null }));
      expect(screen.queryByTestId("order-requested")).toBeNull();
    },
  );

  it("an invalid legacy ready delivery does not claim it is ready for pickup", () => {
    show(order({ status: "ready", fulfilment: "delivery" }));
    expect(screen.getByTestId("order-headline").textContent).toBe("ההזמנה אושרה");
  });

  // MEH-4035: the business gave a later hour.
  it("a late order says the new hour and the one before it, only until it is ready", () => {
    const late = { handover_start: "2030-01-07T08:30:00Z", handover_end: "2030-01-07T09:30:00Z", late_from: { start: "2030-01-07T08:00:00Z", end: "2030-01-07T09:00:00Z" } };
    let view = show(order({ status: "confirmed", ...late }));
    const text = screen.getByTestId("order-late").textContent.replace(/[\u2060\u2066\u2069]/g, "");
    expect(text).toBe("בית העסק מתעכב. השעה החדשה: 10:30–11:30, במקום 10:00–11:00.השעה לא מתאימה? אפשר לפנות לבית העסק.");
    view.unmount();
    view = show(order({ status: "ready", ...late }));
    expect(screen.queryByTestId("order-late")).toBeNull();
    view.unmount();
    show(order({ status: "confirmed" }));
    expect(screen.queryByTestId("order-late")).toBeNull();
  });

  it("confirmed pickup: when and where, the code with its line, what to pay", () => {
    show(order({ status: "confirmed", pickup_code: "4821", pickup_address: "הרצל 12, רחובות", final_total_agorot: 5600 }));
    const when = screen.getByTestId("order-when").textContent;
    expect(when.startsWith("איסוף ב")).toBe(true);
    // Sapir 29/12/2026: the hour says it all, no «אפשר להגיע במועד הזה» under it.
    expect(screen.queryByTestId("order-cant-come")).toBeNull();
    expect(when).toContain("09:00");
    // The address is a line of its own, so it never breaks in the middle.
    expect(when.endsWith(" \u2068הרצל 12, רחובות\u2069")).toBe(true);
    expect(screen.getByTestId("order-code").textContent).toContain("4821");
    expect(screen.getByText("את הקוד אומרים לבית העסק באיסוף")).toBeTruthy();
    expect(screen.getByText("לתשלום לבית העסק: 56 ₪")).toBeTruthy();
  });

  // MEH-3593: the place's «הוראות איסוף», under the line that names the place,
  // so a buyer without an account (WhatsApp only) reads them too.
  it("confirmed pickup: the pickup instructions under the address line", () => {
    show(order({ status: "confirmed", pickup_code: "4821", pickup_address: "הרצל 12, רחובות", pickup_note: "נכנסים מהכניסה האחורית" }));
    expect(screen.getByTestId("order-pickup-note").textContent.replace(/[\u2066-\u2069]/g, "")).toBe("הוראות איסוף: נכנסים מהכניסה האחורית");
    expect(followsInPage("order-when", "order-pickup-note")).toBe(true);
    expect(followsInPage("order-pickup-note", "order-add-to-calendar")).toBe(true);
  });

  it.each([
    ["no note (or an approximate place, which the API sends none for)", { status: "confirmed", pickup_address: "רחובות", pickup_note: null }],
    ["a delivery", { status: "confirmed", fulfilment: "delivery", pickup_address: null, pickup_note: "נכנסים מהכניסה האחורית" }],
    ["a pickup whose address line is empty", { status: "confirmed", pickup_address: null, pickup_note: "נכנסים מהכניסה האחורית" }],
    ["a pending order", { status: "pending", pickup_address: null, pickup_note: "נכנסים מהכניסה האחורית" }],
  ])("no pickup instructions for %s", (_name, over) => {
    show(order(over));
    expect(screen.queryByTestId("order-pickup-note")).toBeNull();
  });

  // MEH-3593: the reminder to check the order at the hand-over.
  it.each([
    ["a pickup that is ready", { status: "ready" }, he.order_status.check_pickup],
  ])("%s: the reminder to check the order", (_name, over, text) => {
    show(order({ pickup_code: "4821", ...over }));
    expect(screen.getByTestId("order-check").textContent).toBe(text);
  });

  // Sapir 31/12/2026: a delivery's reminder waits for its day, 20.11 here.
  describe("the reminder to check a delivery", () => {
    afterEach(() => vi.useRealTimers());
    it.each([
      ["delivery", "the last minute of the day before", "2026-11-19T21:59:00Z", {}, false],
      ["delivery", "the first minute of the day, in Israel", "2026-11-19T22:00:00Z", {}, true],
      ["delivery", "the evening of the day", "2026-11-20T18:00:00Z", {}, true],
      ["delivery", "the day after", "2026-11-20T22:00:00Z", {}, false],
      ["delivery", "the first day, once it moved to the next one", "2026-11-20T09:00:00Z", { handover_start: "2026-11-21T07:00:00Z", handover_end: "2026-11-21T08:00:00Z" }, false],
      ["shipping", "the day before it leaves", "2026-11-19T10:00:00Z", {}, false],
      ["shipping", "the day it leaves", "2026-11-20T10:00:00Z", {}, true],
      ["shipping", "two days later, on its way", "2026-11-22T10:00:00Z", {}, true],
    ])("%s, %s", (fulfilment, _when, now, over, shown) => {
      vi.useFakeTimers({ now: new Date(now), toFake: ["Date"] });
      show(order({ status: "confirmed", pickup_code: "4821", fulfilment, ...over }));
      expect(screen.queryByTestId("order-check")?.textContent ?? null).toBe(shown ? "כשההזמנה מגיעה, כדאי לבדוק שהכול נמצא." : null);
    });
  });

  it("the reminder to check the order stands under the pickup code", () => {
    show(order({ status: "ready", pickup_code: "4821" }));
    expect(followsInPage("order-code", "order-check")).toBe(true);
  });

  it.each([
    ["a pickup not ready yet", { status: "confirmed" }],
    ["a pickup the buyer can't come to", { status: "ready", cant_come: true }],
    ["an order whose time passed, when the page asks if it arrived", { status: "ready", answer_options: ["received", "not_received"] }],
    ["a pending delivery", { status: "pending", fulfilment: "delivery" }],
    ["an order already handed over", { status: "handed" }],
  ])("no reminder to check the order for %s", (_name, over) => {
    show(order(over));
    expect(screen.queryByTestId("order-check")).toBeNull();
  });

  // MEH-4199: the server sends the link only while the order is owed for at
  // its final amount; the page shows it with the code to write in the note.
  it("a prepay link: «מעבר לתשלום» to the business's own page, with the pickup code", () => {
    const link = "https://www.bitpay.co.il/app/me/ABC";
    show(order({ status: "confirmed", pickup_code: "4821", final_total_agorot: 5600, prepay_link: link }));
    const box = screen.getByTestId("order-prepay");
    expect(box.querySelector("a").getAttribute("href")).toBe(link);
    expect(box.textContent).toContain(he.prepay.cta);
    expect(box.textContent).toContain("4821");
    expect(box.textContent).toContain("bitpay.co.il");
  });

  it("a deposit business: the button asks for a deposit, not the full sum", () => {
    const link = "https://www.bitpay.co.il/app/me/ABC";
    show(order({ status: "confirmed", pickup_code: "4821", final_total_agorot: 5600, prepay_link: link, prepay_timing: "deposit" }));
    const box = screen.getByTestId("order-prepay");
    expect(box.textContent).toContain(he.prepay.ask_deposit);
    expect(box.textContent).not.toContain(he.prepay.ask_advance);
  });

  it("no prepay link from the server: no pay button", () => {
    show(order({ status: "confirmed", pickup_code: "4821", final_total_agorot: 5600, prepay_link: null }));
    expect(screen.queryByTestId("order-prepay")).toBeNull();
  });

  it("confirmed pickup without a public address: the line ends at the time", () => {
    show(order({ status: "confirmed", pickup_code: "4821" }));
    expect(screen.getByTestId("order-when").textContent).not.toContain("·");
  });

  it("confirmed delivery: the delivery line, the fee in what to pay", () => {
    show(order({ status: "confirmed", fulfilment: "delivery", delivery_fee_agorot: 1500 }));
    expect(screen.getByTestId("order-when").textContent).toMatch(/^משלוח ב/);
    expect(screen.getByText("לתשלום לבית העסק: 71 ₪")).toBeTruthy();
  });

  // MEH-4542 (pilot 10/12): a delivery order has no pickup, so its code line
  // says when to say it, and never «באיסוף».
  it("confirmed delivery: the code with the delivery line, not the pickup one", () => {
    show(order({ status: "confirmed", fulfilment: "delivery", pickup_code: "4821" }));
    const box = screen.getByTestId("order-code");
    expect(box.textContent).toContain("4821");
    expect(box.textContent).toContain(he.order_status.code_delivery);
    expect(box.textContent).not.toContain(he.order_status.code);
  });

  it("past the cutoff: no cancel button, the approved line instead", () => {
    show(order({ status: "confirmed", can_cancel: false }));
    expect(screen.queryByTestId("order-cancel")).toBeNull();
    expect(screen.getByText("את ההזמנה הזאת כבר אי אפשר לבטל באתר. אפשר לפנות לבית העסק.")).toBeTruthy();
  });

  // MEH-4119: the four steps sit right under the headline; an order that
  // ended without a hand-over shows none.
  it("the progress row: under the headline while the order runs, gone when it ended", () => {
    const { unmount } = show(order());
    const headline = screen.getByTestId("order-headline");
    const bar = screen.getByTestId("order-progress");
    expect(headline.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    unmount();
    show(order({ status: "declined", can_cancel: false }));
    expect(screen.queryByTestId("order-progress")).toBeNull();
  });

  it("closed orders offer nothing to do", () => {
    for (const status of ["declined", "cancelled", "expired", "handed", "no_show"]) {
      expect(statusView(order({ status })).cancel).toBeNull();
    }
  });

  it("says how to cancel after receiving, only once the business took the order (MEH-4467)", () => {
    for (const status of ["confirmed", "ready", "handed"]) {
      const { unmount } = show(order({ status }));
      expect(screen.getByTestId("order-return-terms")).toHaveTextContent(he.order_status.return_terms);
      unmount();
    }
    for (const status of ["pending", "declined", "cancelled", "expired"]) {
      const { unmount } = show(order({ status }));
      expect(screen.queryByTestId("order-return-terms")).toBeNull();
      unmount();
    }
  });
});

describe("the account offer (MEH-4005)", () => {
  it("a guest sees it on the order page; a signed-in buyer does not", () => {
    auth.value = { loading: false, user: null };
    const { unmount } = show(order());
    expect(screen.getByTestId("order-account-offer")).toBeTruthy();
    unmount();
    auth.value = { loading: false, user: { id: 1 } };
    show(order());
    expect(screen.queryByTestId("order-account-offer")).toBeNull();
  });
});

describe("acting on the order", () => {
  it("cancel asks first, then sends the token and shows the new state", async () => {
    api.post.mockResolvedValue({ data: order({ status: "cancelled", can_cancel: false }) });
    const onChange = vi.fn();
    show(order(), onChange);
    fireEvent.click(screen.getByTestId("order-cancel"));
    expect(screen.getByRole("dialog", { name: "לבטל את ההזמנה?" })).toHaveTextContent("בית העסק יקבל הודעה על הביטול.");
    expect(api.post).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByTestId("order-cancel-confirm")));
    expect(api.post).toHaveBeenCalledWith("/product-orders/status/cancel", { token: TOKEN }, { _noAuth: true });
    expect(onChange.mock.calls[0][0].status).toBe("cancelled");
  });

  it("once cancelled, the focus is on «ההזמנה בוטלה» and not lost with the button at the bottom", async () => {
    api.post.mockResolvedValue({ data: order({ status: "cancelled", can_cancel: false }) });
    const view = show(order(), (next) => view.rerender(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrderStatusView order={next} onChange={() => {}} refOf={() => ({ token: TOKEN })} />
      </NextIntlClientProvider>,
    ));
    screen.getByTestId("order-cancel").focus();
    fireEvent.click(screen.getByTestId("order-cancel"));
    fireEvent.click(screen.getByTestId("order-cancel-confirm"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByTestId("order-headline-focus")).toHaveFocus();
  });

  it("a proposal she did not answer: said once, in the headline", () => {
    show(order({ status: "expired", lapsed_proposal: true }));
    expect(screen.getByTestId("order-headline").textContent).toContain("לא אושר בזמן");
    expect(screen.queryByTestId("order-closed-body")).toBeNull();
  });

  it("a proposed change: its new time and total, «מתאים לי» accepts it", async () => {
    const proposal = { slot_start: "2026-11-21T07:00:00Z", slot_end: "2026-11-21T08:00:00Z", total_agorot: 5000, note: "נשארה חלה אחת" };
    api.post.mockResolvedValue({ data: order({ status: "confirmed" }) });
    const onChange = vi.fn();
    show(order({ status: "change_proposed", proposal }), onChange);
    expect(screen.getByTestId("order-headline").textContent).toBe("בית העסק מציע שינוי");
    expect(screen.getByTestId("order-proposal-pending").textContent).toMatch(/^אפשר לענות עד .+\. בלי תשובה, ההזמנה תתבטל\.$/);
    expect(screen.getByTestId("order-proposed-time").textContent).toMatch(/^איסוף מוצע:/);
    expect(screen.queryByTestId("order-when")).toBeNull();
    expect(screen.queryByTestId("order-add-to-calendar")).toBeNull();
    expect(screen.getByText("בית העסק כתב: \u2068נשארה חלה אחת\u2069")).toBeTruthy();
    expect(screen.getAllByText(/^לתשלום לבית העסק/).map((n) => n.textContent)).toEqual(["לתשלום לבית העסק: 50\u00A0₪"]);
    // One way to cancel: the quiet line in this card, not beside «מתאים לי».
    expect(screen.getByTestId("order-proposal").contains(screen.getByTestId("order-cancel"))).toBe(true);
    expect(screen.getByTestId("order-accept").parentElement.children).toHaveLength(1);
    // MEH-4467: what the new sum and hour replace.
    expect(screen.getByTestId("order-proposal-was-total").textContent).toBe("במקום 56\u00A0₪");
    expect(screen.getByTestId("order-proposal-was-time").textContent).toMatch(/^במקום .*09:00–10:00/);
    await act(async () => fireEvent.click(screen.getByTestId("order-accept")));
    expect(api.post).toHaveBeenCalledWith("/product-orders/status/accept-change", { token: TOKEN }, { _noAuth: true });
    expect(onChange).toHaveBeenCalled();
  });

  it("a custom request's first quote replaces no sum (MEH-4467)", () => {
    show(order({ status: "change_proposed", is_custom: true, items: [], estimated_total_agorot: 0, proposal: { slot_start: null, slot_end: null, total_agorot: 18000, note: "" } }));
    expect(screen.queryByTestId("order-proposal-was-total")).toBeNull();
  });

  it("a day order moved to another day names the day she asked for (MEH-4467)", () => {
    show(order({ status: "change_proposed", time_coordinated: true, proposal: { slot_start: "2026-11-22T07:00:00Z", slot_end: "2026-11-22T08:00:00Z", total_agorot: null, note: "" } }));
    expect(screen.getByTestId("order-proposal-was-time").textContent).toMatch(/^במקום /);
    expect(screen.getByTestId("order-proposal-was-time").textContent).not.toMatch(/\d\d:\d\d/);
  });

  it("a proposal that changes neither sum nor hour says nothing about before (MEH-4467)", () => {
    show(order({ status: "change_proposed", proposal: { slot_start: "2026-11-20T07:00:00Z", slot_end: "2026-11-20T08:00:00Z", total_agorot: null, note: "אין לנו קינמון" } }));
    expect(screen.queryByTestId("order-proposal-was-total")).toBeNull();
    expect(screen.queryByTestId("order-proposal-was-time")).toBeNull();
  });

  it("a refused action shows the server's Hebrew reason", async () => {
    const detail = "את ההזמנה הזאת כבר אי אפשר לבטל";
    api.post.mockRejectedValue({ response: { status: 409, data: { detail } } });
    show(order());
    fireEvent.click(screen.getByTestId("order-cancel"));
    await act(async () => fireEvent.click(screen.getByTestId("order-cancel-confirm")));
    expect(screen.getByText(detail)).toBeTruthy();
  });

  // MEH-4467: the button she pressed is gone, and the page stayed where it was.
  describe("after her own action, the focus goes to the headline", () => {
    function Live({ start }) {
      const [now, setNow] = useState(start);
      return (
        <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
          <OrderStatusView order={now} onChange={setNow} refOf={() => ({ token: TOKEN })} />
        </NextIntlClientProvider>
      );
    }
    const headline = () => screen.getByTestId("order-headline-focus");
    const press = async (testId) => {
      fireEvent.click(screen.getByTestId(testId));
      await act(async () => { await Promise.resolve(); });
    };

    // Pressed without focus, as an iPhone does.
    it("a cancel", async () => {
      api.post.mockResolvedValue({ data: order({ status: "cancelled", can_cancel: false }) });
      render(<Live start={order()} />);
      expect(headline()).not.toHaveFocus();
      fireEvent.click(screen.getByTestId("order-cancel"));
      await press("order-cancel-confirm");
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(headline()).toHaveFocus();
    });

    it("«מתאים לי» on a proposed change", async () => {
      api.post.mockResolvedValue({ data: order({ status: "confirmed" }) });
      render(<Live start={order({ status: "change_proposed", proposal: { slot_start: null, slot_end: null, total_agorot: 5000, note: "" } })} />);
      await press("order-accept");
      expect(headline()).toHaveFocus();
    });

    it("not when the order changed by itself", async () => {
      const { rerender } = render(<Live key="a" start={order()} />);
      rerender(<Live key="a" start={order({ status: "confirmed" })} />);
      expect(headline()).not.toHaveFocus();
    });
  });
});

describe("the page around it", () => {
  const mount = (hash) => {
    window.location.hash = hash;
    return render(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrderStatusClient orderId={ID} />
      </NextIntlClientProvider>,
    );
  };

  it("reads the link's token and asks without the saved login (a stale one would 401 a good link)", async () => {
    api.post.mockResolvedValue({ data: order() });
    await act(async () => mount(`#t=${TOKEN}`));
    expect(api.post).toHaveBeenCalledWith("/product-orders/status", { token: TOKEN }, { _noAuth: true });
    expect(screen.getByTestId("order-headline")).toBeTruthy();
  });

  it("reads the ready-only navigation address through the actual status response parser", async () => {
    api.post.mockResolvedValue({ data: order({
      status: "ready", pickup_address: "המכולת, רחובות",
      pickup_navigation_address: "הרצל 12, רחובות",
    }) });
    await act(async () => mount(`#t=${TOKEN}`));
    expect(screen.getByTestId("order-headline").textContent).toBe(he.order_status.ready);
    fireEvent.click(screen.getByTestId("order-nav"));
    const nav = screen.getByTestId("order-nav-links");
    const links = Array.from(nav.querySelectorAll("a")).map((a) => decodeURIComponent(a.href));
    expect(links.some((href) => href.includes("הרצל"))).toBe(true);
    expect(links.every((href) => !href.includes(TOKEN))).toBe(true);
  });

  // MEH-4543 (pilot 10/12): `#t=` is no element, so Next keeps the order
  // sheet's scroll and the page opened at its footer.
  it("a link with the token opens at the top of the page", async () => {
    api.post.mockResolvedValue({ data: order() });
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    await act(async () => mount(`#t=${TOKEN}`));
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
    scrollTo.mockRestore();
  });

  it("opened by id, with no token, the page leaves the scroll alone", async () => {
    api.post.mockResolvedValue({ data: order() });
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    await act(async () => mount(""));
    expect(scrollTo).not.toHaveBeenCalled();
    scrollTo.mockRestore();
  });

  it("with no token it asks by id, with the login", async () => {
    api.post.mockResolvedValue({ data: order() });
    await act(async () => mount(""));
    expect(api.post).toHaveBeenCalledWith("/product-orders/status", { order_id: ID }, undefined);
  });

  it.each([401, 422])("a %s (not signed in, not an order) is the site's 404", async (status) => {
    api.post.mockRejectedValue({ response: { status } });
    await act(async () => mount(`#t=${TOKEN}`));
    expect(notFound).toHaveBeenCalled();
  });

  // MEH-4122: the token's month is over, but her own account's order still
  // opens by id; a guest (no saved login) gets the 404 without a second read.
  it("an old link, signed in: a 404 on the token is retried once by id, with the login", async () => {
    localStorage.setItem("token", "saved");
    api.post.mockRejectedValueOnce({ response: { status: 404 } }).mockResolvedValueOnce({ data: order() });
    await act(async () => mount(`#t=${TOKEN}`));
    expect(api.post).toHaveBeenNthCalledWith(2, "/product-orders/status", { order_id: ID }, undefined);
    expect(notFound).not.toHaveBeenCalled();
    expect(screen.getByTestId("order-headline")).toBeTruthy();
    localStorage.removeItem("token");
  });

  it("an old link, no saved login: says the link stopped working and where the order is", async () => {
    api.post.mockReset();
    api.post.mockRejectedValue({ response: { status: 404 } });
    await act(async () => mount(`#t=${TOKEN}`));
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(notFound).not.toHaveBeenCalled();
    const box = screen.getByTestId("order-link-inactive");
    expect(box.textContent).toContain("הקישור הזה כבר לא פעיל.");
    expect(within(box).getByRole("link")).toHaveAttribute("href", "/my-orders");
  });

  it("a 404 with no token in the link is the site's 404", async () => {
    api.post.mockReset();
    api.post.mockRejectedValue({ response: { status: 404 } });
    await act(async () => mount(""));
    expect(notFound).toHaveBeenCalled();
  });

  it.each([429, 500])("a %s is a failure to try again, not a 404", async (status) => {
    api.post.mockRejectedValue({ response: { status } });
    await act(async () => mount(`#t=${TOKEN}`));
    expect(notFound).not.toHaveBeenCalled();
    expect(screen.getByText(he.order_status.failed)).toBeTruthy();
  });

  it("is never indexed, never followed, and sends no Referer", async () => {
    const meta = await generateMetadata({ params: Promise.resolve({ locale: "he" }) });
    expect(meta.robots).toEqual({ index: false, follow: false });
    expect(meta.referrer).toBe("no-referrer");
  });

  it("the token never reaches telemetry: the shared redactor strips it from a URL", () => {
    expect(redactClaimPath(`https://mehamakor.co.il/he/order/${ID}#t=${TOKEN}`)).toBe(
      `https://mehamakor.co.il/he/order/${ID}#t=[token]`,
    );
    expect(redactClaimPath(`%2Fhe%2Forder%2F${ID}%23t%3D${TOKEN}`)).toBe(`%2Fhe%2Forder%2F${ID}%23t%3D[token]`);
  });
});

// MEH-4066: the page a «ההזמנות שלי» row opens shows the same business photo
// as the row, beside the headline; with no photo, the business's initial.
describe("the business photo", () => {
  const PHOTO = "https://res.cloudinary.com/demo/image/upload/v1/first.jpg";

  it("shows the business's first photo beside the headline", () => {
    show(order({ status: "confirmed", producer_image_url: PHOTO }));
    const cell = screen.getByTestId("order-business-photo");
    const img = cell.querySelector("img");
    expect(img).not.toBeNull();
    expect(decodeURIComponent(img.getAttribute("src"))).toContain("first.jpg");
    // The business is named beside it, so the photo is decorative.
    expect(img.getAttribute("alt")).toBe("");
    expect(screen.getByTestId("order-headline").textContent).toBe("ההזמנה אושרה");
    expect(screen.getByTestId("order-business-name").textContent).toBe("המאפייה של רותי");
  });

  it("names the business once, under the headline, in every status", () => {
    show(order({ status: "cancelled", can_cancel: false, producer_image_url: PHOTO }));
    expect(screen.getByTestId("order-headline").textContent).not.toContain("המאפייה של רותי");
    expect(screen.getByTestId("order-business-name").textContent).toBe("המאפייה של רותי");
  });

  // Sapir 30/12: the name stood twice; the one beside the headline is now the link.
  it("the name opens the shop, and is plain text when its page cannot be opened", () => {
    const read = { id: "0b000000-0000-4000-8000-00000000000b", name: "המאפייה של רותי", slug: "rutis-bakery" };
    show(order({ status: "confirmed" }), undefined, { business: read });
    expect(screen.getByTestId("order-business-link").getAttribute("href")).toBe("/rutis-bakery");
    expect(screen.getAllByText("המאפייה של רותי")).toHaveLength(1);
    cleanup();
    show(order({ status: "confirmed" }));
    expect(screen.queryByTestId("order-business-link")).toBeNull();
    expect(screen.getByTestId("order-business-name").tagName).toBe("P");
  });

  it("a cancelled order she may have paid for says whom to ask about the money", () => {
    show(order({ status: "cancelled", can_cancel: false, refund_note: true }));
    expect(screen.getByTestId("order-refund-note").textContent).toMatch(/^אם כבר שילמתם, הכסף עבר ישירות אל .*המאפייה של רותי.*\. פנו אליהם לגבי ההחזר\.$/);
    cleanup();
    show(order({ status: "cancelled", can_cancel: false, refund_note: false }));
    expect(screen.queryByTestId("order-refund-note")).toBeNull();
  });

  it("shows the business's initial when it has no photo", () => {
    show(order({ producer_image_url: null }));
    const cell = screen.getByTestId("order-business-photo");
    expect(cell.querySelector("img")).toBeNull();
    expect(cell.textContent).toContain("ה");
  });
});

describe("a note on a dish (MEH-4073)", () => {
  it("the buyer sees her note under that dish", () => {
    show(order({ items: [{ name: "חלה", qty: 2, note: "בלי שומשום", unit_price_agorot: 2800, price_unit: "unit", price_is_estimate: false, contains_alcohol: false }] }));
    expect(screen.getByTestId("order-line-note").textContent).toBe("הערה: ⁨בלי שומשום⁩");
  });
});

describe("how to keep each dish, once handed (MEH-4866)", () => {
  const dish = (name, storage_info) => ({ name, qty: 1, unit_price_agorot: 2800, price_unit: "unit", price_is_estimate: false, contains_alcohol: false, storage_info });
  const rows = () => screen.queryAllByTestId("order-line-storage").map((n) => n.textContent);

  it("0, 1 and many: only the lines whose business wrote it, each under its own dish", () => {
    show(order({ status: "handed", can_cancel: false, items: [dish("חלה", null)] }));
    expect(rows()).toEqual([]);
    cleanup();
    show(order({ status: "handed", can_cancel: false, items: [dish("חלה", "לשמור בהקפאה")] }));
    expect(rows()).toEqual(["אחסון ותוקף: ⁨לשמור בהקפאה⁩"]);
    cleanup();
    show(order({ status: "handed", can_cancel: false, items: [dish("חלה", "בקירור, עד 3 ימים"), dish("עוגה", null), dish("כדורים", "לשמור בהקפאה")] }));
    expect(rows()).toEqual(["אחסון ותוקף: ⁨בקירור, עד 3 ימים⁩", "אחסון ותוקף: ⁨לשמור בהקפאה⁩"]);
    const items = within(screen.getByTestId("order-lines")).getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(within(items[1]).queryByTestId("order-line-storage")).toBeNull();
  });
});

describe("a photo beside each dish (MEH-4518)", () => {
  const PHOTO = "https://res.cloudinary.com/demo/image/upload/v1/challah.jpg";
  const dish = (name, image_url) => ({ name, qty: 1, unit_price_agorot: 2800, price_unit: "unit", price_is_estimate: false, contains_alcohol: false, image_url });
  const cells = () => within(screen.getByTestId("order-lines")).queryAllByTestId("product-thumb");

  it("no photo on any line: text rows, no letter squares (MEH-4467)", () => {
    show(order({ items: [dish("חלה", null)] }));
    expect(cells()).toHaveLength(0);
  });

  it("no photo beside one that has: the line keeps its initial cell, hidden from screen readers", () => {
    show(order({ items: [dish("חלה", null), dish("פיתה", PHOTO)] }));
    expect(cells()).toHaveLength(2);
    expect(cells()[0].querySelector("img")).toBeNull();
    expect(cells()[0].textContent).toContain("ח");
    expect(cells()[0].querySelector('[aria-hidden="true"]')).not.toBeNull();
  });

  it("the photo is decorative, and a dish's note stays in its own row beside it", () => {
    show(order({ items: [{ ...dish("חלה", PHOTO), note: "בלי שומשום" }] }));
    const [cell] = cells();
    expect(cell.querySelector("img").getAttribute("alt")).toBe("");
    expect(cell.closest("li").querySelector('[data-testid="order-line-note"]')).not.toBeNull();
  });

  it("1 and many: each line shows its own product's photo, a line without one its initial", () => {
    show(order({ items: [dish("חלה", PHOTO), dish("עוגה", null), dish("לחמניה", PHOTO.replace(".jpg", "-2.jpg"))] }));
    const [first, second, third] = cells();
    expect(first.querySelector("img")).not.toBeNull();
    expect(second.querySelector("img")).toBeNull();
    expect(third.querySelector("img")?.getAttribute("src")).toContain(encodeURIComponent("-2.jpg"));
  });
});

describe("each dish opens its product in the shop", () => {
  const SHOP = "1c000000-0000-4000-8000-00000000000c";
  const CAKE = "2d000000-0000-4000-8000-00000000000d";
  const dish = (name, product_id) => ({ name, qty: 1, unit_price_agorot: 2800, price_unit: "unit", price_is_estimate: false, contains_alcohol: false, product_id });
  const links = () => screen.queryAllByTestId("order-line-link").map((a) => [a.textContent, a.getAttribute("href")]);
  const lines = [dish("חלה", CAKE), dish("עוגה", null)];

  it("a line whose product still exists is a link, a deleted product is plain text", async () => {
    api.get.mockResolvedValue({ data: { id: SHOP, name: "המאפייה של רותי", slug: "ruti" } });
    show(order({ producer_id: SHOP, items: lines }));
    await screen.findByTestId("order-line-link");
    expect(links()).toEqual([["1 × \u2068חלה\u2069", `/ruti?product=${CAKE}`]]);
    expect(screen.getByTestId("order-lines").textContent).toContain("עוגה");
  });

  it("a business whose page cannot be opened: no links, the lines stay", async () => {
    const hidden = SHOP.replace("1c", "3e");
    api.get.mockRejectedValue({ response: { status: 404 } });
    show(order({ producer_id: hidden, items: lines }));
    await waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(links()).toEqual([]);
    expect(screen.getByTestId("order-lines").textContent).toContain("חלה");
  });
});

describe("a custom request (MEH-4389)", () => {
  const custom = (over = {}) => order({ items: [], estimated_total_agorot: 0, is_custom: true, unpriced: (over.final_total_agorot ?? null) === null, guests: 40, note: "עוגת שוקולד ליום הולדת", time_coordinated: true, ...over });

  it("while pending: says a price is coming, shows guests and the request, and no amount", () => {
    show(custom());
    expect(screen.getByTestId("order-headline").textContent).toContain("מחכה למחיר");
    expect(screen.getByTestId("order-custom").textContent).toContain("ל-40 מוזמנים");
    expect(screen.getByTestId("order-custom").textContent).toContain("עוגת שוקולד ליום הולדת");
    expect(document.body.textContent).not.toContain("₪");
  });

  it("shows the photo she sent, and none for a URL that is not https", () => {
    show(custom({ inspiration_image_url: "https://res.cloudinary.com/demo/image/upload/cake.jpg" }));
    expect(screen.getByTestId("order-custom-photo").getAttribute("alt")).toBe("התמונה ששלחתם לדוגמה");
    cleanup();
    show(custom({ inspiration_image_url: "http://example.com/cake.jpg" }));
    expect(screen.queryByTestId("order-custom-photo")).toBeNull();
  });

  it("once she accepted a price: shows that amount", () => {
    show(custom({ status: "confirmed", final_total_agorot: 32000 }));
    expect(document.body.textContent).toContain("320\u00A0₪");
  });
});

// MEH-4467: the cancel deadline is said again after sending.
describe("until when to cancel", () => {
  it("shows the server's deadline on an open order, worded for one not yet confirmed", () => {
    show(order({ cancel_until: "2026-11-19T07:00:00Z" }));
    expect(screen.getByTestId("order-cancel-until").textContent).toBe("אפשר לבטל עד יום חמישי 19.11,\u00a0\u200f09:00, גם אחרי האישור.");
  });

  it("never leaves a bare no-break space between two numbers (RTL would swap them)", () => {
    show(order({ cancel_until: "2026-11-19T07:00:00Z" }));
    expect(screen.getByTestId("order-cancel-until").textContent).not.toMatch(/\d\u00a0\d/);
  });

  it("a proposed change: no second deadline, and its cancel says it is the way to refuse", () => {
    const proposal = { slot_start: "2026-11-21T07:00:00Z", slot_end: "2026-11-21T08:00:00Z", total_agorot: 5000, note: null };
    show(order({ status: "change_proposed", proposal, cancel_until: "2026-11-20T07:00:00Z" }));
    expect(screen.queryByTestId("order-cancel-until")).toBeNull();
    const cancel = screen.getByTestId("order-cancel");
    expect(screen.getByTestId("order-proposal").contains(cancel)).toBe(true);
    expect(cancel.textContent).toBe("לא מתאים, לבטל את ההזמנה");
  });

  it("a confirmed order gets the plain line", () => {
    show(order({ status: "confirmed", cancel_until: "2026-11-19T07:00:00Z" }));
    expect(screen.getByTestId("order-cancel-until").textContent).toBe("אפשר לבטל עד יום חמישי 19.11,\u00a0\u200f09:00.");
  });

  it("no line without a deadline, or once it can no longer be cancelled", () => {
    show(order({ status: "confirmed", cancel_until: null }));
    expect(screen.queryByTestId("order-cancel-until")).toBeNull();
    cleanup();
    show(order({ status: "confirmed", can_cancel: false, cancel_until: "2026-11-19T07:00:00Z" }));
    expect(screen.queryByTestId("order-cancel-until")).toBeNull();
  });
});

describe("what the sum is made of (real-screens check 23/12)", () => {
  const parts = () => screen.queryByTestId("order-price-parts")?.textContent ?? null;
  const DELIVERY = { fulfilment: "delivery", delivery_fee_agorot: 2900, delivery_city: "תל אביב-יפו" };
  // isolate() wraps the city in direction marks, which she does not see.
  const plain = (/** @type {string | null} */ text) => text?.replace(/[\u2066-\u2069]/g, "").replace(/\u00a0/g, " ") ?? null;

  it("names the products and the delivery to her city, which add up to the sum", () => {
    const { container } = show(order(DELIVERY));
    expect(plain(parts())).toBe("מוצרים: 56 ₪משלוח לתל אביב-יפו: 29 ₪");
    expect(plain(container.textContent)).toContain("לתשלום לבית העסק: 85 ₪");
  });

  it("uses the final price once the business set it", () => {
    show(order({ ...DELIVERY, status: "confirmed", final_total_agorot: 5000 }));
    expect(plain(parts())).toContain("מוצרים: 50 ₪");
  });

  it("says «עד» while a weighed product has no final price", () => {
    const items = [{ name: "עוף", qty: 1, unit_price_agorot: 5600, price_unit: "kg", price_is_estimate: true, contains_alcohol: false }];
    show(order({ ...DELIVERY, items }));
    expect(plain(parts())).toContain("מוצרים: עד 56 ₪");
  });

  it("is not shown without a delivery fee", () => {
    show(order({ fulfilment: "delivery", delivery_city: "חיפה" }));
    expect(parts()).toBeNull();
    cleanup();
    show(order());
    expect(parts()).toBeNull();
  });
});

// MEH-4467: the site has no paid mark on the buyer's side, so after hand-over
// the sum is not asked for.
describe("the sum after hand-over", () => {
  it("reads «סה״כ», not «לתשלום»", () => {
    show(order({ status: "handed", can_cancel: false }));
    expect(screen.queryByText(/לתשלום לבית העסק/)).toBeNull();
    expect(screen.getByText(/^סה״כ:/)).toBeTruthy();
  });
});

describe("when she ordered, and what each product cost", () => {
  const line = (over = {}) => ({ name: "חלה", qty: 2, unit_price_agorot: 1500, discount_agorot: 0, price_unit: "unit", price_is_estimate: false, contains_alcohol: false, ...over });
  const cake = line({ name: "עוגה", qty: 1, unit_price_agorot: 5000, discount_agorot: 1000 });
  const prices = () => screen.queryAllByTestId("order-line-price").map((el) => el.textContent);
  const sums = { status: "confirmed", delivery_fee_agorot: 0, final_total_agorot: null };

  it("many: a line's price is its quantity after the discount", () => {
    show(order({ ...sums, items: [line(), cake], estimated_total_agorot: 7000 }));
    expect(prices()).toEqual(["30\u00a0₪", "40\u00a0₪"]);
  });

  it.each([
    ["one line: the sum under it says it", { items: [line()], estimated_total_agorot: 3000 }],
    ["a sum the business changed", { items: [line(), cake], estimated_total_agorot: 7000, final_total_agorot: 6500 }],
    ["a weighed line", { items: [line({ price_is_estimate: true }), cake], estimated_total_agorot: 7000 }],
    ["cancelled: nothing to pay", { items: [line(), cake], estimated_total_agorot: 7000, status: "cancelled" }],
  ])("no price beside a line, %s", (_, over) => {
    show(order({ ...sums, ...over }));
    expect(prices()).toEqual([]);
  });

  it("the date she ordered, once the business answered", () => {
    const { unmount } = show(order({ status: "confirmed", created_at: "2026-11-18T10:00:00Z" }));
    expect(screen.getByTestId("order-placed").textContent).toMatch(/^הוזמן: .*18/);
    unmount();
    show(order({ status: "pending" }));
    expect(screen.queryByTestId("order-placed")).toBeNull();
  });
});
