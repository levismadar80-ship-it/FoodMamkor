// MEH-4876 — an order sent as a gift: the buyer's sheet, what the business and
// the driver see. Matrix: not a gift / ticked and empty / filled; no greeting.
import { afterEach, describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";

const { auth, manual } = vi.hoisted(() => ({ auth: { user: null }, manual: { on: false } }));
vi.mock("@/i18n/navigation", async () => ({ Link: (await import("next/link")).default, useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn(), get: vi.fn((url) => (url === "/cities" ? Promise.resolve({ data: ["חיפה"] }) : undefined)) } }));
vi.mock("@/lib/auth-context", () => ({ useOptionalAuth: () => auth, useAuth: () => auth }));
vi.mock("@/lib/preview-mode", async (orig) => ({ ...(await orig()), useManualOrder: () => manual.on }));
vi.mock("@/lib/use-user-city", async (orig) => ({ ...(await orig()), readUserCity: () => "חיפה" }));

import api from "@/lib/api";
import OrderSheet, { forgetOrderDrafts } from "@/components/public/OrderSheet";
import GiftFacts from "@/components/dashboard/orders/GiftFacts";
import OrderDayRow from "@/components/dashboard/orders/OrderDayRow";
import { stashOrderAgain, takeOrderAgain } from "@/lib/order-again";
import { opensAsGift } from "@/lib/repeat-mark";
import { giftBody, giftPhoneText, giftProblem, NO_GIFT } from "@/lib/order-gift";

const PRODUCER = "7e57a6f0-0000-4000-8000-000000000007";
const BREAD = "0a000000-0000-4000-8000-00000000000a";
const QUOTE = { subtotal_agorot: 5600, delivery_fee_agorot: 3000, total_agorot: 8600, has_estimate: false };
const NOW = Date.parse("2026-12-27T08:00:00Z");
const at = (/** @type {number} */ hours) => new Date(NOW + hours * 3_600_000).toISOString();
const MENU = {
  producer_id: PRODUCER, min_order_agorot: null, cancel_cutoff_hours: 12, lead_time_hours: 0, business_id_number: "512345679",
  products: [{ id: BREAD, name: "חלה", image_url: null, price_min_agorot: 2800, price_max_agorot: 2800, price_unit: "unit", price_is_estimate: false, in_stock: true, contains_alcohol: false }],
  slots: ["pickup", "delivery"].map((fulfilment) => ({ start: at(48), end: at(49), fulfilment, alcohol_ok: true })),
};
const wrap = (/** @type {any} */ node) => render(<NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">{node}</NextIntlClientProvider>);
const sheet = () => wrap(<OrderSheet producer={{ id: PRODUCER }} menu={MENU} picks={{ [BREAD]: 2 }} onClose={() => {}} />);
const go = (/** @type {string} */ way) => fireEvent.click(within(screen.getByTestId("order-sheet-fulfilment")).getByRole("radio", { name: he.producer.detail.order_sheet[way] }));
const type = (/** @type {string} */ field, /** @type {string} */ value) => fireEvent.change(screen.getByTestId(`order-sheet-${field}`), { target: { value } });
const sentOrder = () => vi.mocked(api.post).mock.calls.find(([url]) => url === "/product-orders")?.[1];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  forgetOrderDrafts();
  manual.on = false;
  auth.user = { id: "u1", name: "דנה לוי", phone: "0501234567", phone_verified: true };
  // The city search answers as she types; the reminder offer has its own tests.
  vi.mocked(api.get).mockImplementation(async (url, { params } = {}) => {
    if (url === "/cities") return { data: [params.q] };
    throw new Error(`not answered here: ${url}`);
  });
  vi.mocked(api.post).mockReset().mockImplementation(async (url) =>
    ({ data: url === "/product-orders/quote" ? QUOTE : { id: "0c000000-0000-4000-8000-00000000000c", status_token: "t".repeat(43) } }));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the gift in the order sheet", () => {
  it("is offered on a delivery only, and not when the owner adds the order", () => {
    const { unmount } = sheet();
    expect(screen.queryByTestId("order-sheet-gift")).toBeNull();
    go("delivery");
    expect(screen.getByTestId("order-sheet-gift")).not.toBeChecked();
    expect(screen.queryByTestId("order-sheet-gift-fields")).toBeNull();
    expect(screen.queryByTestId("order-sheet-gift-payer")).toBeNull();
    unmount();
    manual.on = true;
    sheet();
    go("delivery");
    expect(screen.queryByTestId("order-sheet-gift")).toBeNull();
  });

  it("ticked: asks for the recipient without the buyer's own saved details", () => {
    sheet();
    go("delivery");
    expect(screen.getByTestId("order-sheet-city")).toHaveValue("חיפה");
    expect(screen.getByTestId("order-sheet-repeat")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("order-sheet-gift"));
    for (const field of ["gift-name", "gift-phone", "gift-message", "city"]) expect(screen.getByTestId(`order-sheet-${field}`)).toHaveValue("");
    for (const field of ["gift-name", "gift-phone", "gift-message", "city", "address"]) expect(screen.getByTestId(`order-sheet-${field}`)).toHaveAttribute("autocomplete", "off");
    expect(screen.getByTestId("order-sheet-name")).toHaveValue("דנה לוי");
    expect(screen.getByTestId("order-sheet-gift-payer")).toBeInTheDocument();
    expect(screen.queryByTestId("order-sheet-repeat")).toBeNull();
    // Cleared: her own city is back.
    fireEvent.click(screen.getByTestId("order-sheet-gift"));
    expect(screen.getByTestId("order-sheet-city")).toHaveValue("חיפה");
  });

  it("her own address and the recipient's never stand in for each other", () => {
    sheet();
    go("delivery");
    type("city", "חיפה");
    type("address", "הבית שלי 5");
    fireEvent.click(screen.getByTestId("order-sheet-gift"));
    expect(screen.getByTestId("order-sheet-address")).toHaveValue("");
    type("city", "עכו");
    type("address", "הרצל 1");
    fireEvent.click(screen.getByTestId("order-sheet-gift"));
    expect(screen.getByTestId("order-sheet-city")).toHaveValue("חיפה");
    expect(screen.getByTestId("order-sheet-address")).toHaveValue("הבית שלי 5");
  });

  it("her own entry code is never sent with the recipient's address, and comes back when the box is cleared", async () => {
    sheet();
    go("delivery");
    type("city", "חיפה");
    type("address", "הבית שלי 5");
    type("address-details", "דירה 4, קוד 1234");
    fireEvent.click(screen.getByTestId("order-sheet-gift"));
    expect(screen.getByTestId("order-sheet-address-details")).toHaveValue("");
    fireEvent.click(screen.getByTestId("order-sheet-gift"));
    expect(screen.getByTestId("order-sheet-address-details")).toHaveValue("דירה 4, קוד 1234");
    fireEvent.click(screen.getByTestId("order-sheet-gift"));
    type("gift-name", "נועה כהן");
    type("gift-phone", "04-812-3456");
    type("city", "עכו");
    type("address", "הרצל 1");
    type("address-details", "קומה 2");
    await waitFor(() => expect(screen.getByTestId("order-sheet-send")).toBeEnabled());
    fireEvent.submit(screen.getByTestId("order-sheet"));
    await waitFor(() => expect(sentOrder()).toBeTruthy());
    expect(sentOrder().delivery_address).toBe("הרצל 1, קומה 2");
    expect(JSON.stringify(sentOrder())).not.toContain("קוד 1234");
  });

  it("reopened as a gift, a draft kept from before does not stand in for it", () => {
    const { unmount } = sheet();
    go("delivery");
    type("address", "הבית שלי 5");
    type("address-details", "דירה 4");
    unmount();
    stashOrderAgain(PRODUCER, [], "change", false, true);
    takeOrderAgain(PRODUCER);
    const again = sheet();
    expect(screen.getByTestId("order-sheet-gift")).toBeChecked();
    for (const field of ["city", "address", "address-details"]) expect(screen.getByTestId(`order-sheet-${field}`)).toHaveValue("");
    // Clearing the box brings her own unsent address back; ticking sets it aside again.
    fireEvent.click(screen.getByTestId("order-sheet-gift"));
    expect(screen.getByTestId("order-sheet-address")).toHaveValue("הבית שלי 5");
    expect(screen.getByTestId("order-sheet-address-details")).toHaveValue("דירה 4");
    fireEvent.click(screen.getByTestId("order-sheet-gift"));
    // What she types into the gift is kept as any draft is.
    type("gift-name", "נועה כהן");
    again.unmount();
    sheet();
    expect(screen.getByTestId("order-sheet-gift-name")).toHaveValue("נועה כהן");
  });

  it("a gift order cancelled to change opens as a gift, on a delivery", () => {
    stashOrderAgain(PRODUCER, [], "change", false, true);
    takeOrderAgain(PRODUCER);
    sheet();
    expect(screen.getByTestId("order-sheet-gift")).toBeChecked();
    expect(screen.getByTestId("order-sheet-city")).toHaveValue("");
    // The next ordinary hand-off does not.
    stashOrderAgain(PRODUCER, []);
    takeOrderAgain(PRODUCER);
    expect(opensAsGift(PRODUCER)).toBe(false);
  });

  const fill = async () => {
    sheet();
    go("delivery");
    fireEvent.click(screen.getByTestId("order-sheet-gift"));
    type("gift-name", "נועה כהן");
    type("gift-phone", "04-812-3456");
    type("city", "עכו");
    type("address", "הרצל 1");
    await waitFor(() => expect(screen.getByTestId("order-sheet-send")).toBeEnabled());
  };

  it("sends the recipient beside the buyer, with no greeting when there is none", async () => {
    await fill();
    expect(screen.queryByTestId("order-sheet-save-address")).toBeNull();
    fireEvent.submit(screen.getByTestId("order-sheet"));
    await waitFor(() => expect(sentOrder()).toBeTruthy());
    expect(sentOrder()).toMatchObject({ customer_name: "דנה לוי", phone: "0501234567", delivery_city: "עכו", gift: { recipient_name: "נועה כהן", recipient_phone: "04-812-3456" } });
    expect(sentOrder().gift).not.toHaveProperty("message");
  });

  it("a number that cannot be dialled is said, and nothing is sent", async () => {
    await fill();
    type("gift-phone", "123");
    fireEvent.blur(screen.getByTestId("order-sheet-gift-phone"));
    expect(screen.getByTestId("order-sheet-gift-phone")).toHaveAttribute("aria-invalid", "true");
    fireEvent.submit(screen.getByTestId("order-sheet"));
    expect((await screen.findAllByText(he.error.api.order_gift_phone)).length).toBeGreaterThan(1);
    expect(sentOrder()).toBeUndefined();
  });

  it("switching to pickup drops the gift from what is sent", async () => {
    await fill();
    go("pickup");
    expect(screen.queryByTestId("order-sheet-gift-payer")).toBeNull();
    await waitFor(() => expect(screen.getByTestId("order-sheet-send")).toBeEnabled());
    fireEvent.submit(screen.getByTestId("order-sheet"));
    await waitFor(() => expect(sentOrder()).toBeTruthy());
    expect(sentOrder()).not.toHaveProperty("gift");
  });
});

describe("lib/order-gift", () => {
  it("names the first field the server would refuse, and reads a landline", () => {
    expect(giftProblem(NO_GIFT)).toBe("name");
    expect(giftProblem({ ...NO_GIFT, name: "נועה", phone: "12" })).toBe("phone");
    // A mobile one digit short is as long as a landline.
    expect(giftProblem({ ...NO_GIFT, name: "נועה", phone: "050-123-456" })).toBe("phone");
    expect(giftProblem({ ...NO_GIFT, name: "נועה", phone: "+972 52-987-6543" })).toBeNull();
    expect(giftBody({ ...NO_GIFT, name: "נועה" })).toEqual({});
    expect(giftPhoneText("97248123456")).toBe("04-812-3456");
    expect(giftPhoneText("972529876543")).toBe("052-987-6543");
  });
});

const ORDER = {
  id: "o1", status: "confirmed", fulfilment: "delivery", owed: true, source: "site",
  slot_start: "2026-12-04T07:00:00Z", slot_end: "2026-12-04T08:00:00Z",
  items: [{ name: "חלה", qty: 2, unit_price_agorot: 2800, price_unit: "unit", price_is_estimate: false, contains_alcohol: false }],
  estimated_total_agorot: 5600, final_total_agorot: null, delivery_fee_agorot: 0,
  customer_name: "דנה לוי", customer_phone: "972501234567", delivery_city: "עכו", delivery_address: "הרצל 1", note: null,
  gift: { recipient_name: "נועה כהן", recipient_phone: "972529876543", message: "מזל טוב" },
};

describe("what the business reads", () => {
  it("the card: whom to deliver to, the greeting, who pays, and not to collect", () => {
    wrap(<GiftFacts order={ORDER} />);
    const text = screen.getByTestId("order-gift").textContent.replace(/[\u2066-\u2069]/g, "");
    for (const part of ["מתנה · למסירה: נועה כהן, 052-987-6543", "ברכה: מזל טוב", "הזמנה ותשלום: דנה לוי, 050-123-4567", "לא לגבות במסירה"]) expect(text).toContain(part);
  });

  it("an ordinary order draws nothing, and a gift with no greeting has no empty line", () => {
    const { container, unmount } = wrap(<GiftFacts order={{ ...ORDER, gift: null }} />);
    expect(container).toBeEmptyDOMElement();
    unmount();
    wrap(<GiftFacts order={{ ...ORDER, gift: { ...ORDER.gift, message: null } }} />);
    expect(screen.queryByTestId("order-gift-message")).toBeNull();
  });

  it("the day sheet names and calls the recipient, and asks for no money", () => {
    wrap(<OrderDayRow order={ORDER} />);
    const row = within(screen.getByTestId("order-day-row"));
    expect(row.getByTestId("order-day-call")).toHaveAttribute("href", "tel:+972529876543");
    expect(row.getByText("נועה כהן")).toHaveClass("font-semibold");
    expect(row.queryByTestId("order-day-to-pay")).toBeNull();
    expect(row.getByTestId("order-gift")).toHaveTextContent("לא לגבות במסירה");
  });
});
