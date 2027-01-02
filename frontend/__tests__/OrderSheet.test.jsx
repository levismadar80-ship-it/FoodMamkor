// MEH-3216 stage 5c — the order sheet and its helpers.
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("@/i18n/navigation", async () => ({ Link: (await import("next/link")).default, useRouter: () => ({ push }) }));
vi.mock("@/lib/analytics", async (original) => ({ ...(await original()), trackEvent: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn(), get: vi.fn(() => Promise.resolve({ data: [] })) } }));

import { takeOrderSent } from "@/lib/order-sent-mark";
import { trackEvent } from "@/lib/analytics";
import api from "@/lib/api";
import OrderSheet, { forgetOrderDrafts } from "@/components/public/OrderSheet";
import { runSignOutCleanups } from "@/lib/sign-out-cleanup";
import { cancelDeadline, cancelPassed, fulfilmentsOffered, orderBody, slotsFor } from "@/lib/order-sheet";

const PRODUCER = "7e57a6f0-0000-4000-8000-000000000007";
const BREAD = "0a000000-0000-4000-8000-00000000000a";
const WINE = "0b000000-0000-4000-8000-00000000000b";
const ORDER = "0c000000-0000-4000-8000-00000000000c";
const TOKEN = "t".repeat(43);

const product = (id, over = {}) => ({
  id,
  name: "חלה",
  image_url: null,
  price_min_agorot: 2800,
  price_max_agorot: 2800,
  price_unit: "unit",
  price_is_estimate: false,
  in_stock: true,
  contains_alcohol: false,
  ...over,
});
const slot = (start, end, over = {}) => ({ start, end, fulfilment: "pickup", alcohol_ok: true, ...over });
const MENU = {
  producer_id: PRODUCER,
  min_order_agorot: null,
  cancel_cutoff_hours: 12,
  lead_time_hours: 0,
  business_id_number: "", // what a buyer's menu holds (MEH-4467)
  products: [product(BREAD), product(WINE, { name: "יין", contains_alcohol: true })],
  slots: [
    slot("2026-11-20T10:00:00Z", "2026-11-20T11:00:00Z"),
    slot("2026-11-20T08:00:00Z", "2026-11-20T09:00:00Z"),
    slot("2026-11-20T22:00:00Z", "2026-11-20T23:00:00Z", { alcohol_ok: false }),
    slot("2026-11-21T08:00:00Z", "2026-11-21T09:00:00Z", { fulfilment: "delivery" }),
  ],
};
const QUOTE = { subtotal_agorot: 5600, delivery_fee_agorot: 0, total_agorot: 5600, has_estimate: false };

describe("order-sheet helpers", () => {
  it("offers only the ways that have a slot, and orders slots by time", () => {
    expect(fulfilmentsOffered(MENU, false)).toEqual(["pickup", "delivery"]);
    expect(fulfilmentsOffered({ ...MENU, slots: MENU.slots.slice(0, 1) }, false)).toEqual(["pickup"]);
    expect(slotsFor(MENU, "pickup", false).map((s) => s.start)).toEqual([
      "2026-11-20T08:00:00Z",
      "2026-11-20T10:00:00Z",
      "2026-11-20T22:00:00Z",
    ]);
  });

  it("hides the night slots from an order with alcohol", () => {
    expect(slotsFor(MENU, "pickup", true)).toHaveLength(2);
  });

  it("puts the cancel deadline the business's cutoff before the slot", () => {
    expect(cancelDeadline("2026-11-20T10:00:00Z", 12)).toBe("2026-11-19T22:00:00.000Z");
    expect(cancelDeadline("nope", 12)).toBeNull();
  });

  it("knows when that deadline is already behind her", () => {
    const deadline = "2026-11-19T22:00:00.000Z";
    expect(cancelPassed(deadline, Date.parse(deadline) - 1)).toBe(false);
    expect(cancelPassed(deadline, Date.parse(deadline))).toBe(true);
  });

  it("sends the city and address only for a delivery, and no empty note", () => {
    const base = {
      producerId: PRODUCER, picks: { [BREAD]: 2 }, slotStart: "s", name: " דנה ", phone: "050", code: "123456",
      city: "חיפה", address: "הרצל 1", note: "  ", ageDeclared: false, key: "k",
    };
    const pickup = orderBody({ ...base, fulfilment: "pickup" });
    expect(pickup).not.toHaveProperty("delivery_city");
    expect(pickup).not.toHaveProperty("note");
    expect(pickup.customer_name).toBe("דנה");
    expect(pickup.items).toEqual([{ product_id: BREAD, qty: 2 }]);
    expect(orderBody({ ...base, fulfilment: "delivery" })).toMatchObject({ delivery_city: "חיפה", delivery_address: "הרצל 1" });
  });
});

const SEND_56 = "שליחת הבקשה · 56\u00a0₪";
const NOT_A_PARTY = "לא מול מהמקור.";
/** MEH-3658: ways and slots are buttons now, picked by their value. */
const pick = (testId, value) => fireEvent.click(screen.getByTestId(testId).querySelector(`[data-value="${value}"]`));

function renderSheet(picks = { [BREAD]: 2 }, producer = { id: PRODUCER, payment_info: { methods: ["bit", "cash"] } }, onStale = () => {}, menu = MENU) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderSheet producer={producer} menu={menu} picks={picks} onStale={onStale} onClose={() => {}} />
    </NextIntlClientProvider>,
  );
}

describe("«מתאים גם» in the sheet", () => {
  const JAM = "0d000000-0000-4000-8000-00000000000d";
  const more = ["1", "2", "3"].map((n) => `0e000000-0000-4000-8000-00000000000${n}`);
  const menu = (jam = {}) => ({
    ...MENU,
    products: [product(BREAD, { pairs_with: [JAM] }), product(JAM, { name: "ריבה", ...jam }), ...more.map((id, i) => product(id, { name: `עוגיה ${i}` }))],
    slots: [slot(new Date(Date.now() + 2 * 86_400_000).toISOString(), new Date(Date.now() + 2 * 86_400_000 + 3_600_000).toISOString())],
  });
  /** The page around the sheet holds the cart. */
  function Cart({ start, jam }) {
    const [picks, setPicks] = useState(start);
    return (
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrderSheet producer={{ id: PRODUCER }} menu={menu(jam)} picks={picks} onClose={() => {}}
          onChange={(key, qty) => setPicks((old) => ({ ...old, [key]: qty }))} />
      </NextIntlClientProvider>
    );
  }
  beforeEach(() => { vi.mocked(api.post).mockReset(); forgetOrderDrafts(); });

  it("one tap moves it from the offer to the order", async () => {
    render(<Cart start={{ [BREAD]: 1 }} />);
    fireEvent.click(within(screen.getByTestId("order-pairs")).getByTestId("order-add"));
    expect(screen.queryByTestId("order-pairs")).toBeNull();
    expect(screen.getByTestId("order-sheet-lines").textContent).toContain("ריבה");
    await waitFor(() => expect(screen.getAllByTestId("order-plus")[1]).toHaveFocus());
  });

  it("the fourth line folds the list, and the focus goes to its row", async () => {
    render(<Cart start={{ [BREAD]: 1, [more[0]]: 1, [more[1]]: 1 }} />);
    fireEvent.click(within(screen.getByTestId("order-pairs")).getByTestId("order-add"));
    await waitFor(() => expect(screen.getByTestId("order-sheet-fold")).toHaveFocus());
  });

  it("a folded cart still shows the offer, and one that is not sold now is not there", () => {
    const four = { [BREAD]: 1, ...Object.fromEntries(more.map((id) => [id, 1])) };
    const { unmount } = render(<Cart start={four} />);
    expect(screen.getAllByTestId("order-pair")).toHaveLength(1);
    unmount();
    render(<Cart start={four} jam={{ in_stock: false }} />);
    expect(screen.queryByTestId("order-pairs")).toBeNull();
  });
});

const DAY_MS = 86_400_000;
/** The menu's first slot, moved to start `ms` from now. */
const slotIn = (/** @type {number} */ ms) => ({
  ...MENU.slots[0],
  start: new Date(Date.now() + ms).toISOString(),
  end: new Date(Date.now() + ms + 3_600_000).toISOString(),
});

describe("OrderSheet", () => {
  beforeEach(() => {
    vi.mocked(api.post).mockReset();
    push.mockReset();
    forgetOrderDrafts();
  });

  // MEH-4821: beside a long business name the 44px close shrank to 30px.
  it("the close button keeps its width beside a long title", async () => {
    renderSheet();
    expect(await screen.findByTestId("order-sheet-x")).toHaveClass("size-touch", "shrink-0");
  });

  // MEH-4467, on a real iPhone: with the words loose in the grey button Safari
  // kept the old drawing when the sum came, and it read «חת הבקשה 5!».
  it("the send button's words are in one layer, before the sum and after it", async () => {
    vi.mocked(api.post).mockResolvedValue({ data: QUOTE });
    renderSheet();
    const words = await screen.findByTestId("order-sheet-send-label");
    expect(words.textContent).not.toContain("56");
    expect(words).toHaveClass("will-change-transform");
    await waitFor(() => expect(screen.getByTestId("order-sheet-send").textContent).toBe(SEND_56));
    expect(screen.getByTestId("order-sheet-send-label")).toBe(words);
  });

  it("shows the server's total and the disclosure lines before sending", async () => {
    vi.mocked(api.post).mockResolvedValue({ data: QUOTE });
    renderSheet();
    await waitFor(() => expect(screen.getByTestId("order-sheet-send").textContent).toBe(SEND_56));
    expect(api.post).toHaveBeenCalledWith("/product-orders/quote", {
      producer_id: PRODUCER,
      items: [{ product_id: BREAD, qty: 2 }],
      fulfilment: "pickup",
    });
    // No slot picked yet, so no cancel deadline: the payment sentence alone.
    expect(screen.getByTestId("order-sheet-terms").textContent).toBe("משלמים ישירות לבית העסק (ביט, מזומן), לא באתר.");
    expect(screen.getByTestId("order-sheet-seller").textContent).toContain(NOT_A_PARTY);
    // Baymard 20/12: the return policy before sending, inside the disclosures.
    const refund = screen.getByTestId("order-sheet-refund");
    const sheet = he.producer.detail.order_sheet;
    expect(refund.textContent).toBe(sheet.refund_line);
    expect(screen.getByTestId("order-sheet-disclosures").contains(refund)).toBe(true);
    expect(screen.queryByTestId("order-sheet-age")).toBeNull();
  });

  it("names the seller before the order behind «פרטי המוכר»: name, «מספר עוסק», and the city only when there is one", async () => {
    vi.mocked(api.post).mockResolvedValue({ data: QUOTE });
    const seller = { name: "המאפייה של רותי", number: "512345679", city: "רחובות" };
    vi.mocked(api.get).mockResolvedValueOnce({ data: seller }).mockResolvedValueOnce({ data: { ...seller, city: null } });
    const details = () => screen.getByTestId("order-sheet-seller-details").firstElementChild?.textContent;
    const { unmount } = renderSheet({ [BREAD]: 1 }, { id: PRODUCER, name: "המאפייה של רותי", city: "רחובות" });
    // MEH-4467: the number can be the owner's ID number: nothing asks for it before the tap.
    expect(api.get).not.toHaveBeenCalledWith(`/producers/${PRODUCER}/seller`);
    fireEvent.click(screen.getByTestId("order-sheet-seller-toggle"));
    expect(screen.getByTestId("order-sheet-wrong-item").textContent).toBe("הגיע פגום או שונה? פנו לבית העסק.");
    await waitFor(() => expect(details()).toBe("המוכר: המאפייה של רותימס׳ עוסק 512345679רחובות"));
    expect(api.get).toHaveBeenCalledWith(`/producers/${PRODUCER}/seller`);
    unmount();
    renderSheet({ [BREAD]: 1 }, { id: PRODUCER, name: "המאפייה של רותי", city: " " });
    fireEvent.click(screen.getByTestId("order-sheet-seller-toggle"));
    await waitFor(() => expect(details()).toBe("המוכר: המאפייה של רותימס׳ עוסק 512345679"));
  });

  // MEH-4821: section 11 of the privacy law wants the notice beside the request for the details.
  it("keeps the privacy line and the fresh-food line in view, and the returns behind the toggle", () => {
    vi.mocked(api.post).mockResolvedValue({ data: QUOTE });
    renderSheet({ [BREAD]: 1 });
    const phone = screen.getByTestId("order-sheet-phone-help");
    const privacy = screen.getByTestId("order-sheet-privacy");
    expect(privacy).toBeVisible();
    expect(phone.compareDocumentPosition(privacy) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(privacy.compareDocumentPosition(screen.getByTestId("order-sheet-fresh")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByTestId("order-sheet-fresh")).toBeVisible();
    expect(screen.getByTestId("order-sheet-refund")).not.toBeVisible();
    expect(screen.getByTestId("order-sheet-seller-toggle")).toHaveTextContent("החזרות ופרטי המוכר");
  });

  it("asks for the age declaration when a line is alcohol", () => {
    vi.mocked(api.post).mockResolvedValue({ data: QUOTE });
    renderSheet({ [WINE]: 1 });
    expect(screen.getByTestId("order-sheet-age")).toBeTruthy();
  });

  it("sends the request and lands on the status page with its token in the hash", async () => {
    vi.mocked(api.post).mockImplementation(async (url) => {
      if (url === "/product-orders/quote") return { data: QUOTE };
      if (url === "/product-orders/phone-code") return { data: {} };
      return { data: { id: ORDER, status_token: TOKEN } };
    });
    window.history.replaceState(null, "", "/shop?from=cart-reminder"); // the email's link
    // The cart saved for this business is cleared once the order is sent.
    localStorage.setItem(`meh_cart_${PRODUCER}`, JSON.stringify({ at: Date.now(), picks: { [BREAD]: 2 } }));
    renderSheet();
    pick("order-sheet-slot", "2026-11-20T08:00:00Z");
    fireEvent.change(screen.getByTestId("order-sheet-name"), { target: { value: "דנה לוי" } });
    fireEvent.change(screen.getByTestId("order-sheet-phone"), { target: { value: "0501234567" } });
    fireEvent.click(screen.getByTestId("order-sheet-send-code"));
    fireEvent.change(await screen.findByTestId("order-sheet-code"), { target: { value: "123456" } });
    await waitFor(() => expect(screen.getByTestId("order-sheet-send")).toBeEnabled());
    fireEvent.submit(screen.getByTestId("order-sheet"));
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/order/${ORDER}#t=${TOKEN}`));
    expect(takeOrderSent(ORDER)).toBe(true); // the order page opens its flower once
    expect(trackEvent).toHaveBeenCalledWith("order_sent", { from: "cart-reminder" }); // Refs MEH-4069
    expect(localStorage.getItem(`meh_cart_${PRODUCER}`)).toBeNull();
    const sent = vi.mocked(api.post).mock.calls.find(([url]) => url === "/product-orders")[1];
    expect(sent).toMatchObject({ slot_start: "2026-11-20T08:00:00Z", code: "123456", customer_name: "דנה לוי" });
    expect(sent).not.toHaveProperty("total_agorot");
  });

  describe("a price that changed while the sheet was open (MEH-3216)", () => {
    const KNOWS = { ...QUOTE, takes_expected_total: true };
    const RAISED = { ...KNOWS, subtotal_agorot: 8000, total_agorot: 8000 };
    /** The server as it is: an order whose expected sum is not today's is refused. */
    const server = (/** @type {any[]} */ ...quotes) => vi.mocked(api.post).mockImplementation(async (url, body) => {
      if (url === "/product-orders/quote") return { data: quotes.length > 1 ? quotes.shift() : quotes[0] };
      if (body.expected_total_agorot !== undefined && body.expected_total_agorot !== quotes[0].total_agorot) {
        throw { response: { status: 409, data: { detail: { code: "order_price_changed", message: PRICE_CHANGED, params: {} } } } };
      }
      return { data: { id: ORDER, status_token: TOKEN } };
    });
    const PRICE_CHANGED = he.error.api.order_price_changed;
    const orders = () => vi.mocked(api.post).mock.calls.filter(([url]) => url === "/product-orders").map(([, body]) => /** @type {any} */ (body));
    const press = async () => {
      await waitFor(() => expect(screen.getByTestId("order-sheet-send")).toBeEnabled());
      fireEvent.submit(screen.getByTestId("order-sheet"));
    };
    const open = (onStale = vi.fn()) => {
      renderSheet(undefined, undefined, onStale);
      pick("order-sheet-slot", "2026-11-20T08:00:00Z");
      return onStale;
    };

    it("is said, with the new sum on the button, and ordered only at a second press", async () => {
      server(KNOWS, RAISED);
      const onStale = open();
      await press();
      expect(await screen.findByText(PRICE_CHANGED)).toBeInTheDocument();
      expect(push).not.toHaveBeenCalled();
      await waitFor(() => expect(screen.getByTestId("order-sheet-send").textContent).toContain("80"));
      expect(screen.getByText(PRICE_CHANGED)).toBeInTheDocument(); // the new sum does not wipe the reason
      expect(onStale).not.toHaveBeenCalled(); // a failed menu read there would empty the cart
      await press();
      await waitFor(() => expect(push).toHaveBeenCalledWith(`/order/${ORDER}#t=${TOKEN}`));
      expect(orders().map((body) => body.expected_total_agorot)).toEqual([QUOTE.total_agorot, 8000]);
    });

    it("sends no sum to a server that did not say it takes one", async () => {
      server(QUOTE);
      open();
      await press();
      await waitFor(() => expect(orders()).toHaveLength(1));
      expect(orders()[0]).not.toHaveProperty("expected_total_agorot");
    });
  });

  it("never shows a pickup total for a delivery, and sends only after the matching total", async () => {
    vi.mocked(api.post).mockImplementation(async (url, body) =>
      body.fulfilment === "delivery"
        ? { data: { ...QUOTE, delivery_fee_agorot: 3000, total_agorot: 8600 } }
        : { data: QUOTE },
    );
    renderSheet();
    pick("order-sheet-slot", "2026-11-20T08:00:00Z");
    await waitFor(() => expect(screen.getByTestId("order-sheet-send").textContent).toBe(SEND_56));
    expect(screen.getByTestId("order-sheet-send").disabled).toBe(false);
    pick("order-sheet-fulfilment", "delivery");
    // No city yet: no total at all, and no sending.
    expect(screen.queryByTestId("order-sheet-totals")).toBeNull();
    expect(screen.getByTestId("order-sheet-send").textContent).toBe("שליחת הבקשה");
    expect(screen.getByTestId("order-sheet-send").disabled).toBe(true);
    fireEvent.change(screen.getByTestId("order-sheet-city"), { target: { value: "חיפה" } });
    await waitFor(() => expect(screen.getByTestId("order-sheet-send").textContent).toBe("שליחת הבקשה · 86\u00a0₪"));
    // MEH-4004: products / delivery / total, each a line of its own.
    expect(screen.getByTestId("order-sheet-subtotal").textContent).toMatch(/^56\s₪$/);
    expect(screen.getByTestId("order-sheet-fee").textContent).toMatch(/^30\s₪$/);
    expect(screen.getByTestId("order-sheet-total").textContent).toMatch(/^86\s₪$/);
    expect(api.post).toHaveBeenLastCalledWith("/product-orders/quote", expect.objectContaining({ delivery_city: "חיפה" }));
    expect(screen.getByTestId("order-sheet-send").disabled).toBe(false);
  });

  it("reads the menu again when the server says a pick is gone", async () => {
    const onStale = vi.fn();
    vi.mocked(api.post).mockRejectedValue({ response: { status: 409, data: { detail: "אחד המוצרים כבר לא זמין להזמנה. צריך לעדכן את ההזמנה" } } });
    renderSheet(undefined, undefined, onStale);
    expect(await screen.findByText("אחד המוצרים כבר לא זמין להזמנה. צריך לעדכן את ההזמנה")).toBeTruthy();
    expect(onStale).toHaveBeenCalled();
  });

  it("ordering switched off on send: the sheet stays open with the sentence and reads nothing again (MEH-4467)", async () => {
    const onStale = vi.fn();
    const sentence = he.error.api.orders_not_taking;
    vi.mocked(api.post).mockImplementation(async (url) => {
      if (url === "/product-orders/quote") return { data: QUOTE };
      throw { response: { status: 404, data: { detail: { code: "orders_not_taking", message: sentence, params: {} } } } };
    });
    renderSheet(undefined, undefined, onStale);
    pick("order-sheet-slot", "2026-11-20T08:00:00Z");
    await waitFor(() => expect(screen.getByTestId("order-sheet-send")).toBeEnabled());
    fireEvent.submit(screen.getByTestId("order-sheet"));
    expect(await screen.findByText(sentence)).toBeTruthy();
    expect(onStale).not.toHaveBeenCalled();
    expect(screen.getByTestId("order-sheet")).toBeInTheDocument();
  });

  it("shows the server's Hebrew refusal and stays open", async () => {
    vi.mocked(api.post).mockImplementation(async (url) => {
      if (url === "/product-orders/quote") return { data: QUOTE };
      throw { response: { status: 409, data: { detail: "המועד שנבחר כבר לא זמין. צריך לבחור מועד אחר" } } };
    });
    renderSheet();
    pick("order-sheet-slot", "2026-11-20T08:00:00Z");
    await waitFor(() => expect(screen.getByTestId("order-sheet-send")).toBeEnabled());
    fireEvent.submit(screen.getByTestId("order-sheet"));
    fireEvent.submit(screen.getByTestId("order-sheet"));
    expect(await screen.findByText("המועד שנבחר כבר לא זמין. צריך לבחור מועד אחר")).toBeTruthy();
    expect(screen.getByTestId("order-sheet-send")).toBeDisabled();
    expect(vi.mocked(api.post).mock.calls.filter(([url]) => url === "/product-orders")).toHaveLength(1);
    expect((within(screen.getByTestId("order-sheet-slot")).getAllByRole("radio").find((option) => option.dataset.value === "2026-11-20T08:00:00Z") ?? null)).toBeNull();
    pick("order-sheet-slot", "2026-11-20T10:00:00Z");
    expect(screen.getByTestId("order-sheet-send")).toBeEnabled();
    expect(screen.getByText("המועד שנבחר כבר לא זמין. צריך לבחור מועד אחר")).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
  });

  it("after a taken slot, shows the hours the server offers now", async () => {
    const fresh = {
      ...MENU,
      slots: [MENU.slots[1], slot("2026-11-20T12:00:00Z", "2026-11-20T13:00:00Z"), MENU.slots[3]],
    };
    vi.mocked(api.get).mockResolvedValue({ data: fresh });
    vi.mocked(api.post).mockImplementation(async (url) => {
      if (url === "/product-orders/quote") return { data: QUOTE };
      throw { response: { status: 409, data: { detail: "המועד שנבחר כבר לא זמין. צריך לבחור מועד אחר" } } };
    });
    renderSheet();
    pick("order-sheet-slot", "2026-11-20T08:00:00Z");
    await waitFor(() => expect(screen.getByTestId("order-sheet-send")).toBeEnabled());
    fireEvent.submit(screen.getByTestId("order-sheet"));
    const slots = () => screen.getByTestId("order-sheet-slot");
    await waitFor(() => expect(slots().querySelector('[data-value="2026-11-20T12:00:00Z"]')).not.toBeNull());
    expect(api.get).toHaveBeenCalledWith(`/producers/${PRODUCER}/order-menu`);
    // The rejected hour stays out even though the fresh menu still lists it.
    expect(slots().querySelector('[data-value="2026-11-20T08:00:00Z"]')).toBeNull();
    expect(slots().querySelector('[data-value="2026-11-20T10:00:00Z"]')).toBeNull();
    vi.mocked(api.get).mockReset();
  });

  // MEH-3216 follow-up: the time filled while she was ordering. The fresh menu
  // lists it as full, so it comes back «מלא» beside the times still open.
  it("a time that filled while she ordered comes back «מלא», and the open time stays", async () => {
    const fresh = { ...MENU, slots: [MENU.slots[0], MENU.slots[3]], full_slots: [MENU.slots[1]] };
    vi.mocked(api.get).mockResolvedValue({ data: fresh });
    vi.mocked(api.post).mockImplementation(async (url) => {
      if (url === "/product-orders/quote") return { data: QUOTE };
      throw { response: { status: 409, data: { detail: "המועד שנבחר כבר לא זמין. צריך לבחור מועד אחר" } } };
    });
    renderSheet();
    pick("order-sheet-slot", "2026-11-20T08:00:00Z");
    await waitFor(() => expect(screen.getByTestId("order-sheet-send")).toBeEnabled());
    fireEvent.submit(screen.getByTestId("order-sheet"));
    const taken = () => (within(screen.getByTestId("order-sheet-slot")).getAllByRole("radio").find((option) => option.dataset.value === "2026-11-20T08:00:00Z") ?? null);
    await waitFor(() => expect(taken()?.textContent).toContain("מלא"));
    fireEvent.click(/** @type {HTMLElement} */ (taken()));
    // 10:00 the same day is still open, so the block points at the row above.
    expect(screen.getByTestId("order-sheet-full-none").textContent).toBe(he.producer.detail.order_sheet.full_same_day);
    expect((within(screen.getByTestId("order-sheet-slot")).getAllByRole("radio").find((option) => option.dataset.value === "2026-11-20T10:00:00Z") ?? null)).not.toBeNull();
    vi.mocked(api.get).mockReset();
  });

  // MEH-3658 — the lighter sheet. State × count: ways 1 / 2, slots 1 / 2–4 / 5+
  // × more closed / open, note closed / open.
  it("shows no way switch when one way is offered, and the delivery one when two are", () => {
    vi.mocked(api.post).mockResolvedValue({ data: QUOTE });
    const { unmount } = render(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrderSheet producer={{ id: PRODUCER }} menu={{ ...MENU, slots: MENU.slots.slice(0, 2) }} picks={{ [BREAD]: 1 }} onClose={() => {}} />
      </NextIntlClientProvider>,
    );
    expect(screen.queryByTestId("order-sheet-fulfilment")).toBeNull();
    unmount();
    renderSheet();
    const radios = screen.getByTestId("order-sheet-fulfilment").querySelectorAll("[role=radio]");
    expect([...radios].map((b) => [b.textContent, b.getAttribute("aria-checked")])).toEqual([["איסוף עצמי", "true"], ["משלוח", "false"]]);
  });

  it("does not name a cancel time that already passed", async () => {
    vi.mocked(api.post).mockResolvedValue({ data: QUOTE });
    renderSheet({ [BREAD]: 1 }, { id: PRODUCER }, () => {}, { ...MENU, cancel_cutoff_hours: 24, slots: [slotIn(DAY_MS / 2)] });
    await waitFor(() => expect(screen.getByTestId("order-sheet-send").disabled).toBe(false));
    // Beside the send, not among the small print (MEH-4467).
    expect(screen.queryByTestId("order-sheet-terms")).toBeNull();
    expect(screen.getByTestId("order-sheet-cancel-passed").textContent).toBe(
      "אחרי האישור, אפשר לבטל או לשנות רק מול בית העסק.",
    );
  });

  it("says nothing of cancelling on a day order, whose hour is set later", async () => {
    vi.mocked(api.post).mockResolvedValue({ data: QUOTE });
    renderSheet({ [BREAD]: 1 }, { id: PRODUCER }, () => {}, { ...MENU, time_mode: "day", cancel_cutoff_hours: 24, slots: [slotIn(DAY_MS / 2)] });
    await waitFor(() => expect(screen.getByTestId("order-sheet-send").disabled).toBe(false));
    expect(document.body.textContent).not.toContain("אי אפשר לבטל");
    expect(document.body.textContent).not.toContain("אפשר לבטל עד");
  });

  it("states the cancel rule and no moment on a day order that is days ahead (MEH-4821)", async () => {
    vi.mocked(api.post).mockResolvedValue({ data: QUOTE });
    renderSheet({ [BREAD]: 1 }, { id: PRODUCER }, () => {}, { ...MENU, time_mode: "day", cancel_cutoff_hours: 24, slots: [slotIn(5 * DAY_MS)] });
    await waitFor(() => expect(screen.getByTestId("order-sheet-send").disabled).toBe(false));
    expect(document.body.textContent).toContain("אפשר לבטל עד 24 שעות לפני האיסוף או המשלוח.");
    expect(document.body.textContent).not.toContain("אפשר לבטל עד יום");
  });

  it("picks the only slot for her, and waits for a tap when there are several", async () => {
    // The slots are on 20/11/2026: freeze the day, or their cancel time is past.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-01T08:00:00Z"));
    vi.mocked(api.post).mockResolvedValue({ data: QUOTE });
    const { unmount } = render(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrderSheet producer={{ id: PRODUCER }} menu={{ ...MENU, slots: [slotIn(5 * DAY_MS)] }} picks={{ [BREAD]: 1 }} onClose={() => {}} />
      </NextIntlClientProvider>,
    );
    const only = screen.getByTestId("order-sheet-slot").querySelectorAll("[role=radio]");
    expect(only).toHaveLength(1);
    expect(only[0].getAttribute("aria-checked")).toBe("true");
    await waitFor(() => expect(screen.getByTestId("order-sheet-send").disabled).toBe(false));
    // The deadline follows the picked slot: the cancel sentence joins the line.
    expect(screen.getByTestId("order-sheet-terms").textContent).toMatch(/^אפשר לבטל עד /);
    vi.useRealTimers();
    unmount();
    renderSheet();
    await waitFor(() => expect(screen.getByTestId("order-sheet-send").textContent).toBe(SEND_56));
    expect(screen.getByTestId("order-sheet-send").disabled).toBe(true);
    expect(screen.getByTestId("order-sheet-slot").querySelector("[aria-checked=true]")).toBeNull();
    pick("order-sheet-slot", "2026-11-20T10:00:00Z");
    expect(screen.getByTestId("order-sheet-send").disabled).toBe(false);
  });

  it("shows a day row when the slots span days, with no «more» up to seven", () => {
    vi.mocked(api.post).mockResolvedValue({ data: QUOTE });
    const many = Array.from({ length: 6 }, (_, i) => slot(`2026-11-2${i}T08:00:00Z`, `2026-11-2${i}T09:00:00Z`));
    const { unmount } = render(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrderSheet producer={{ id: PRODUCER }} menu={{ ...MENU, slots: many }} picks={{ [BREAD]: 1 }} onClose={() => {}} />
      </NextIntlClientProvider>,
    );
    const days = () => screen.getByTestId("order-sheet-day").querySelectorAll("[role=radio]");
    // MEH-4010: six days, one time each → a day row of six, no «more».
    expect(days()).toHaveLength(6);
    expect(screen.queryByTestId("order-sheet-more-days")).toBeNull();
    expect(screen.getByTestId("order-sheet-slot").querySelectorAll("[role=radio]")).toHaveLength(1);
    unmount();
    // Two days in MENU's pickup: Friday's two times in view.
    renderSheet();
    expect(days()).toHaveLength(2);
    expect(screen.getByTestId("order-sheet-slot").querySelectorAll("[role=radio]")).toHaveLength(2);
  });

  it("keeps the note behind «+ הערה להזמנה» until she opens it, and sends what she wrote", async () => {
    vi.mocked(api.post).mockImplementation(async (url) => {
      if (url === "/product-orders/quote") return { data: QUOTE };
      return { data: { id: ORDER, status_token: TOKEN } };
    });
    renderSheet();
    expect(screen.queryByTestId("order-sheet-note")).toBeNull();
    expect(screen.getByTestId("order-sheet-add-note").textContent).toBe("הערה להזמנה");
    fireEvent.click(screen.getByTestId("order-sheet-add-note"));
    expect(screen.queryByTestId("order-sheet-add-note")).toBeNull();
    fireEvent.change(screen.getByTestId("order-sheet-note"), { target: { value: "בלי שומשום" } });
    pick("order-sheet-slot", "2026-11-20T08:00:00Z");
    await waitFor(() => expect(screen.getByTestId("order-sheet-send")).toBeEnabled());
    fireEvent.submit(screen.getByTestId("order-sheet"));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const sent = vi.mocked(api.post).mock.calls.find(([url]) => url === "/product-orders")[1];
    expect(sent.note).toBe("בלי שומשום");
  });

  it("puts a short phone label with its help line, and the estimate on the button", async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { ...QUOTE, has_estimate: true } });
    renderSheet();
    expect(screen.getByText("טלפון נייד")).toBeTruthy();
    expect(screen.getByTestId("order-sheet-phone-help").textContent).toBe("לקוד ולעדכונים בוואטסאפ");
    await waitFor(() => expect(screen.getByTestId("order-sheet-send").textContent).toBe("שליחת הבקשה · עד\u00a056\u00a0₪"));
  });
  it("moves focus into the note when it opens", () => {
    vi.mocked(api.post).mockResolvedValue({ data: QUOTE });
    renderSheet();
    fireEvent.click(screen.getByTestId("order-sheet-add-note"));
    expect(screen.getByTestId("order-sheet-note")).toHaveFocus();
  });

  it("gives the slot group one tab stop, and arrow keys pick the next slot", () => {
    vi.mocked(api.post).mockResolvedValue({ data: QUOTE });
    renderSheet();
    const group = screen.getByTestId("order-sheet-slot");
    expect(group.getAttribute("aria-required")).toBe("true");
    const radios = () => [...group.querySelectorAll("[role=radio]")];
    // MEH-4010: Friday in view, its two times.
    expect(radios().map((b) => b.tabIndex)).toEqual([0, -1]);
    fireEvent.keyDown(radios()[0], { key: "ArrowDown" });
    expect(radios().map((b) => b.getAttribute("aria-checked"))).toEqual(["false", "true"]);
    expect(radios()[1]).toHaveFocus();
    expect(radios().map((b) => b.tabIndex)).toEqual([-1, 0]);
    fireEvent.keyDown(radios()[1], { key: "ArrowDown" });
    expect(radios()[0].getAttribute("aria-checked")).toBe("true");
  });

  it("clears the picked slot when she switches the way", () => {
    vi.mocked(api.post).mockResolvedValue({ data: QUOTE });
    renderSheet();
    pick("order-sheet-slot", "2026-11-20T10:00:00Z");
    pick("order-sheet-fulfilment", "delivery");
    // One delivery slot: picked for her.
    expect(screen.getByTestId("order-sheet-slot").querySelector("[aria-checked=true]").getAttribute("data-value")).toBe("2026-11-21T08:00:00Z");
    pick("order-sheet-fulfilment", "pickup");
    expect(screen.getByTestId("order-sheet-slot").querySelector("[aria-checked=true]")).toBeNull();
  });

  it.each(["city", "address"])("clears a chosen delivery time after editing %s", (field) => {
    vi.mocked(api.post).mockResolvedValue({ data: QUOTE });
    const second = slot("2026-11-21T11:00:00Z", "2026-11-21T12:00:00Z", { fulfilment: "delivery" });
    renderSheet(undefined, undefined, undefined, { ...MENU, slots: [...MENU.slots, second] });
    pick("order-sheet-fulfilment", "delivery");
    pick("order-sheet-slot", second.start);
    const selected = (id) => within(screen.getByTestId(id)).queryByRole("radio", { checked: true });
    expect(selected("order-sheet-slot")).toHaveAttribute("data-value", second.start);
    fireEvent.change(screen.getByTestId(`order-sheet-${field}`), { target: { value: "חיפה" } });
    expect(selected("order-sheet-slot")).toBeNull();
    expect(selected("order-sheet-fulfilment")).toHaveAttribute("data-value", "delivery");
  });

  it("ties the phone help line to the phone field", () => {
    vi.mocked(api.post).mockResolvedValue({ data: QUOTE });
    renderSheet();
    const help = screen.getByTestId("order-sheet-phone-help");
    expect(screen.getByTestId("order-sheet-phone").getAttribute("aria-describedby")).toBe(help.id);
  });

  // MEH-3640 (Nielsen #1): a greyed-out «שליחת הבקשה» says why.
  it("says a city is missing only while a delivery has no city", async () => {
    vi.mocked(api.post).mockResolvedValue({ data: QUOTE });
    renderSheet();
    expect(screen.queryByTestId("order-sheet-needs-city")).toBeNull();
    pick("order-sheet-fulfilment", "delivery");
    expect(screen.getByTestId("order-sheet-needs-city").textContent).toBe("כתבו עיר כדי לראות את הסכום.");
    fireEvent.change(screen.getByTestId("order-sheet-city"), { target: { value: "חיפה" } });
    expect(screen.queryByTestId("order-sheet-needs-city")).toBeNull();
  });

  // MEH-3640 (Nielsen #3): closing the sheet keeps what she typed, not the code.
  it("keeps the name, phone and address after closing and opening again", async () => {
    vi.mocked(api.post).mockResolvedValue({ data: QUOTE });
    const first = renderSheet();
    pick("order-sheet-fulfilment", "delivery");
    fireEvent.change(screen.getByTestId("order-sheet-city"), { target: { value: "חיפה" } });
    fireEvent.change(screen.getByTestId("order-sheet-address"), { target: { value: "הרצל 1" } });
    fireEvent.change(screen.getByTestId("order-sheet-name"), { target: { value: "דנה לוי" } });
    fireEvent.change(screen.getByTestId("order-sheet-phone"), { target: { value: "0501234567" } });
    first.unmount();
    renderSheet();
    expect(screen.getByTestId("order-sheet-fulfilment").querySelector("[aria-checked=true]").getAttribute("data-value")).toBe("delivery");
    expect(screen.getByTestId("order-sheet-city").value).toBe("חיפה");
    expect(screen.getByTestId("order-sheet-address").value).toBe("הרצל 1");
    expect(screen.getByTestId("order-sheet-name").value).toBe("דנה לוי");
    expect(screen.getByTestId("order-sheet-phone").value).toBe("0501234567");
  });

  // 23/12: on a shared device the next person's order opened with them.
  it("a sign-out forgets the name and phone", async () => {
    vi.mocked(api.post).mockResolvedValue({ data: QUOTE });
    const { unmount } = renderSheet();
    fireEvent.change(screen.getByTestId("order-sheet-name"), { target: { value: "דנה לוי" } });
    fireEvent.change(screen.getByTestId("order-sheet-phone"), { target: { value: "0501234567" } });
    unmount();
    runSignOutCleanups();
    renderSheet();
    expect(screen.getByTestId("order-sheet-name").value).toBe("");
    expect(screen.getByTestId("order-sheet-phone").value).toBe("");
  });

  it("starts empty for another business", async () => {
    vi.mocked(api.post).mockResolvedValue({ data: QUOTE });
    const first = renderSheet();
    fireEvent.change(screen.getByTestId("order-sheet-name"), { target: { value: "דנה לוי" } });
    first.unmount();
    renderSheet(undefined, { id: "7e57a6f0-0000-4000-8000-000000000008", payment_info: { methods: ["cash"] } });
    expect(screen.getByTestId("order-sheet-name").value).toBe("");
  });
  it("never keeps the code, the slot or the age box", async () => {
    vi.mocked(api.post).mockImplementation(async (url) => (url === "/product-orders/phone-code" ? { data: {} } : { data: QUOTE }));
    const first = renderSheet({ [WINE]: 1 });
    pick("order-sheet-slot", "2026-11-20T08:00:00Z");
    fireEvent.click(screen.getByTestId("order-sheet-age"));
    fireEvent.change(screen.getByTestId("order-sheet-phone"), { target: { value: "0501234567" } });
    fireEvent.click(screen.getByTestId("order-sheet-send-code"));
    fireEvent.change(await screen.findByTestId("order-sheet-code"), { target: { value: "123456" } });
    first.unmount();
    renderSheet({ [WINE]: 1 });
    expect(screen.getByTestId("order-sheet-phone").value).toBe("0501234567");
    expect(screen.getByTestId("order-sheet-slot").querySelector("[aria-checked=true]")).toBeNull();
    expect(screen.getByTestId("order-sheet-age").checked).toBe(false);
    expect(screen.queryByTestId("order-sheet-code")?.value ?? "").toBe("");
  });

  it("forgets the draft once the request was sent", async () => {
    vi.mocked(api.post).mockImplementation(async (url) => {
      if (url === "/product-orders/quote") return { data: QUOTE };
      if (url === "/product-orders/phone-code") return { data: {} };
      return { data: { id: ORDER, status_token: TOKEN } };
    });
    const first = renderSheet();
    pick("order-sheet-slot", "2026-11-20T08:00:00Z");
    fireEvent.change(screen.getByTestId("order-sheet-name"), { target: { value: "דנה לוי" } });
    fireEvent.change(screen.getByTestId("order-sheet-phone"), { target: { value: "0501234567" } });
    fireEvent.click(screen.getByTestId("order-sheet-send-code"));
    fireEvent.change(await screen.findByTestId("order-sheet-code"), { target: { value: "123456" } });
    await waitFor(() => expect(screen.getByTestId("order-sheet-send")).toBeEnabled());
    fireEvent.submit(screen.getByTestId("order-sheet"));
    await waitFor(() => expect(push).toHaveBeenCalled());
    first.unmount();
    renderSheet();
    expect(screen.getByTestId("order-sheet-name").value).toBe("");
  });

  it("falls back to an offered way when the kept one is no longer offered", async () => {
    vi.mocked(api.post).mockResolvedValue({ data: QUOTE });
    const first = renderSheet();
    pick("order-sheet-fulfilment", "delivery");
    fireEvent.change(screen.getByTestId("order-sheet-name"), { target: { value: "דנה לוי" } });
    first.unmount();
    const pickupOnly = { ...MENU, slots: MENU.slots.filter((s) => s.fulfilment === "pickup") };
    render(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrderSheet producer={{ id: PRODUCER, payment_info: { methods: ["cash"] } }} menu={pickupOnly} picks={{ [BREAD]: 1 }} onClose={() => {}} />
      </NextIntlClientProvider>,
    );
    // One way left: no picker, and no delivery fields from the kept «משלוח».
    expect(screen.queryByTestId("order-sheet-fulfilment")).toBeNull();
    expect(screen.queryByTestId("order-sheet-city")).toBeNull();
    await waitFor(() => expect(api.post).toHaveBeenLastCalledWith("/product-orders/quote", expect.objectContaining({ fulfilment: "pickup" })));
    expect(screen.getByTestId("order-sheet-name").value).toBe("דנה לוי");
  });

  // MEH-4467: the same filled form, once while the business rests and once
  // after the rest ended with the sheet still open.
  const HOUR_MS = 3_600_000;
  it.each([
    ["still resting", HOUR_MS, true],
    ["the rest is over", -HOUR_MS, false],
  ])("an observant business: %s", async (_label, offset, resting) => {
    vi.mocked(api.post).mockImplementation(async (url) => {
      if (url === "/product-orders/quote") return { data: QUOTE };
      return { data: {} };
    });
    renderSheet(undefined, undefined, undefined, { ...MENU, resting_until: new Date(Date.now() + offset).toISOString() });
    expect(Boolean(screen.queryByTestId("order-sheet-resting"))).toBe(resting);
    pick("order-sheet-slot", "2026-11-20T08:00:00Z");
    fireEvent.change(screen.getByTestId("order-sheet-name"), { target: { value: "דנה לוי" } });
    fireEvent.change(screen.getByTestId("order-sheet-phone"), { target: { value: "0501234567" } });
    fireEvent.click(screen.getByTestId("order-sheet-send-code"));
    fireEvent.change(await screen.findByTestId("order-sheet-code"), { target: { value: "123456" } });
    await waitFor(() => expect(screen.getByTestId("order-sheet-send").textContent).toBe(SEND_56));
    await waitFor(() => expect(screen.getByTestId("order-sheet-send").disabled).toBe(resting));
  });

  it("no rest notice on an ordinary day (MEH-4467)", () => {
    renderSheet();
    expect(screen.queryByTestId("order-sheet-resting")).toBeNull();
  });
});
