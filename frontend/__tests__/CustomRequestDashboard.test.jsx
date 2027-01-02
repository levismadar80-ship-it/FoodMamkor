// @ts-check
// MEH-4389: a custom request in the owner dashboard. The settings switch it on
// (with its days ahead); the order card names it, shows guests, request text
// and photo, never «0 ₪»; a pending one offers «שליחת מחיר», not «לאשר», and
// the price is required.
import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));

import api from "@/lib/api";
import OrderCard from "@/components/dashboard/orders/OrderCard";
import OrderDayRow from "@/components/dashboard/orders/OrderDayRow";
import OrderSettingsCard from "@/components/dashboard/orders/OrderSettingsCard";
import { buttonsFor } from "@/components/dashboard/orders/OrderActions";
import { ProposeDialog } from "@/components/dashboard/orders/OrderDialogs";

const DAY_MS = 24 * 60 * 60 * 1000; // eslint-disable-line no-magic-numbers -- a day from now
const PHOTO = "https://res.cloudinary.com/demo/image/upload/v1/cake.jpg";

/** @param {Record<string, any>} over */
function order(over = {}) {
  const start = new Date(Date.now() + 5 * DAY_MS).toISOString();
  return {
    id: "o-1",
    producer_id: "p-1",
    status: "pending",
    fulfilment: "pickup",
    slot_start: start,
    slot_end: start,
    time_coordinated: true,
    handover_start: null,
    handover_end: null,
    items: [],
    estimated_total_agorot: 0,
    final_total_agorot: null,
    delivery_fee_agorot: 0,
    customer_name: "נועה",
    customer_phone: "972501234567",
    delivery_address: null,
    delivery_city: null,
    place_label: null,
    note: "עוגת יום הולדת עם פרחים",
    expires_at: null,
    age_declared: false,
    has_estimate: true,
    is_custom: true,
    // As the server says it (product_order_paid.is_unpriced).
    unpriced: over.is_custom !== false && (over.final_total_agorot ?? null) === null,
    guests: 40,
    inspiration_image_url: null,
    ...over,
  };
}

/** @param {any} ui @param {any} [messages] */
const wrap = (ui, messages = he) => (
  <NextIntlClientProvider locale={messages === he ? "he" : "en"} messages={messages} timeZone="Asia/Jerusalem">{ui}</NextIntlClientProvider>
);

describe("OrderCard: a custom request (MEH-4389)", () => {
  it("names it, says what was asked and for how many, and shows no «0 ₪» before a price", () => {
    render(wrap(<ul><OrderCard order={order()} onChanged={() => {}} /></ul>));
    expect(screen.getByTestId("order-custom-badge").textContent).toBe("בקשה אישית");
    const custom = screen.getByTestId("order-custom");
    expect(within(custom).getByText("בקשה אישית ל-40 מוזמנים")).toBeTruthy();
    expect(screen.getByTestId("order-custom-note").textContent).toBe("מה הלקוח ביקש: ⁨עוגת יום הולדת עם פרחים⁩");
    expect(screen.getByTestId("order-total").textContent).toBe("מחכה למחיר שלכם");
    expect(screen.queryByTestId("order-lines")).toBeNull();
    expect(screen.queryByTestId("order-custom-photo")).toBeNull();
  });

  it.each([
    ["delivery", "המחיר, כולל המשלוח"],
    ["pickup", "המחיר"],
  ])("MEH-4467: the price of a %s is all the buyer pays, and the field says so", (fulfilment, label) => {
    render(wrap(<ProposeDialog order={order({ fulfilment })} slots={[]} onClose={() => {}} onDone={() => {}} />));
    expect(screen.getByTestId("order-propose-total")).toHaveAccessibleName(expect.stringMatching(new RegExp(`^${label}( \\*)?$`)));
  });

  it("its deadline speaks of a price and a request, not an order", () => {
    render(wrap(<ul><OrderCard order={order({ expires_at: new Date(Date.now() + DAY_MS).toISOString() })} onChanged={() => {}} /></ul>));
    expect(screen.getByText(/^אם לא תשלחו מחיר עד .+, הבקשה תתבטל\.$/)).toBeTruthy();
  });

  it("links the buyer's photo when she sent one", () => {
    render(wrap(<ul><OrderCard order={order({ inspiration_image_url: PHOTO })} onChanged={() => {}} /></ul>));
    const link = /** @type {HTMLAnchorElement} */ (screen.getByTestId("order-custom-photo"));
    expect(link.getAttribute("href")).toBe(PHOTO);
    expect(link.getAttribute("rel")).toBe("noopener noreferrer nofollow");
    expect(link.getAttribute("target")).toBe("_blank");
  });

  it("shows the buyer's photo as a picture inside that link, named for a screen reader", () => {
    render(wrap(<ul><OrderCard order={order({ inspiration_image_url: PHOTO })} onChanged={() => {}} /></ul>));
    const img = screen.getByTestId("order-custom-photo").querySelector("img");
    expect(img?.getAttribute("alt")).toBe("תמונה לדוגמה מהלקוח");
  });

  it("a photo URL that is not https is not a link", () => {
    render(wrap(<ul><OrderCard order={order({ inspiration_image_url: "javascript:alert(1)" })} onChanged={() => {}} /></ul>));
    expect(screen.queryByTestId("order-custom-photo")).toBeNull();
  });

  it("a price sent and not yet accepted shows that price, not «מחכה למחיר»", () => {
    const sent = order({ status: "change_proposed", proposal: { slot_start: null, slot_end: null, total_agorot: 45000, note: "עוגה" } });
    render(wrap(<ul><OrderCard order={sent} onChanged={() => {}} /></ul>));
    expect(screen.getByTestId("order-total").textContent).toBe("לתשלום: 450\u00A0₪");
  });

  it("an accepted price shows the total", () => {
    render(wrap(<ul><OrderCard order={order({ status: "confirmed", final_total_agorot: 45000 })} onChanged={() => {}} /></ul>));
    expect(screen.getByTestId("order-total").textContent).toBe("לתשלום: 450\u00A0₪");
  });

  it("a guest count of one and two reads as Hebrew does", () => {
    const { unmount } = render(wrap(<ul><OrderCard order={order({ guests: 1 })} onChanged={() => {}} /></ul>));
    expect(screen.getByText("בקשה אישית למוזמן אחד")).toBeTruthy();
    unmount();
    render(wrap(<ul><OrderCard order={order({ guests: 2 })} onChanged={() => {}} /></ul>));
    expect(screen.getByText("בקשה אישית לשני מוזמנים")).toBeTruthy();
  });

  it("a regular order is unchanged: no badge, its lines and total", () => {
    const regular = order({
      is_custom: false, guests: null, has_estimate: false, note: null, estimated_total_agorot: 2800,
      items: [{ name: "חלה", qty: 1, unit_price_agorot: 2800, price_unit: "unit", price_is_estimate: false, contains_alcohol: false }],
    });
    render(wrap(<ul><OrderCard order={regular} onChanged={() => {}} /></ul>));
    expect(screen.queryByTestId("order-custom-badge")).toBeNull();
    expect(screen.getByTestId("order-lines")).toBeTruthy();
    expect(screen.getByTestId("order-total").textContent).toBe("לתשלום: 28\u00A0₪");
  });
});

describe("buttonsFor: a pending custom request (MEH-4389)", () => {
  // MEH-4431: «with a price and an hour» posts once; without this the refusal
  // case after it counted that post as its own.
  beforeEach(() => vi.clearAllMocks());

  it("offers «שליחת מחיר» and «לדחות», never «לאשר»", () => {
    expect(buttonsFor(order(), new Date()).map((b) => b.key)).toEqual(["price", "decline"]);
  });

  it("a regular pending order still offers confirm first", () => {
    expect(buttonsFor(order({ is_custom: false }), new Date())[0].key).toBe("confirm");
  });

  it("the price dialog refuses to send without a price", async () => {
    api.post.mockResolvedValue({ data: order({ status: "change_proposed" }) });
    render(wrap(<ul><OrderCard order={order()} onChanged={() => {}} /></ul>));
    await act(async () => fireEvent.click(screen.getByTestId("order-action-price")));
    const dialog = screen.getByTestId("order-propose-dialog");
    expect(within(dialog).getByText("שליחת מחיר ללקוח")).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText(/מה כולל המחיר/), { target: { value: "עוגה ל-40" } });
    await act(async () => fireEvent.submit(dialog.querySelector("form") ?? dialog));
    expect(within(dialog).getByText("צריך לכתוב מחיר")).toBeTruthy();
    expect(api.post).not.toHaveBeenCalled();
    expect(within(dialog).queryByLabelText(/מועד אחר/)).toBeNull();
  });

  it("with a price and an hour it sends both, and no other slot", async () => {
    api.post.mockResolvedValue({ data: order({ status: "change_proposed" }) });
    render(wrap(<ul><OrderCard order={order()} onChanged={() => {}} /></ul>));
    await act(async () => fireEvent.click(screen.getByTestId("order-action-price")));
    const dialog = screen.getByTestId("order-propose-dialog");
    fireEvent.change(screen.getByTestId("order-propose-total"), { target: { value: "450" } });
    fireEvent.change(screen.getByTestId("order-propose-handover-time-hour"), { target: { value: "10" } });
    fireEvent.change(screen.getByTestId("order-propose-handover-time-minute"), { target: { value: "00" } });
    fireEvent.change(within(dialog).getByLabelText(/מה כולל המחיר/), { target: { value: "עוגה ל-40" } });
    await act(async () => fireEvent.submit(dialog.querySelector("form") ?? dialog));
    const body = api.post.mock.calls[0][1];
    expect(api.post.mock.calls[0][0]).toMatch(/propose-change$/);
    expect(body).toMatchObject({ total_agorot: 45000, slot_start: null, note: "עוגה ל-40" });
    expect(body.handover_from).toBeTruthy();
  });
});

describe("OrderDayRow: the day sheet (MEH-4389)", () => {
  it("says it is a custom request, for how many, and what was asked", () => {
    render(wrap(<ul><OrderDayRow order={order()} /></ul>));
    expect(screen.getByTestId("order-day-custom").textContent).toBe("בקשה אישית ל-40 מוזמנים");
    expect(screen.getByText("מה הלקוח ביקש: ⁨עוגת יום הולדת עם פרחים⁩")).toBeTruthy();
  });
});

const SETTINGS = {
  enabled: true,
  auto_confirm: false,
  auto_confirm_slot_cap: null,
  cancel_cutoff_hours: 24,
  shabbat_observant: true,
  min_order_agorot: null,
  slot_minutes: 60,
  lead_time_hours: 24,
  business_id_number: "512345679",
  alcohol_licensed: false,
  custom_requests: false,
  custom_lead_days: 3,
  producer_id: "11111111-1111-4111-8111-111111111111",
};

describe("OrderSettingsCard: custom requests (MEH-4389)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("off: no days field, and the body says off", async () => {
    api.put.mockResolvedValue({ data: SETTINGS });
    render(wrap(<OrderSettingsCard settings={SETTINGS} onSaved={() => {}} />));
    expect(screen.queryByTestId("orders-custom-panel")).toBeNull();
    await act(async () => fireEvent.click(screen.getByTestId("orders-settings-save")));
    expect(api.put.mock.calls[0][1]).toMatchObject({ custom_requests: false, custom_lead_days: 3 });
  });

  it("on: the days field appears and its choice is saved", async () => {
    api.put.mockResolvedValue({ data: SETTINGS });
    render(wrap(<OrderSettingsCard settings={SETTINGS} onSaved={() => {}} />));
    fireEvent.click(screen.getByTestId("orders-custom"));
    const days = /** @type {HTMLSelectElement} */ (screen.getByTestId("orders-custom-days"));
    expect(days.querySelector('option[value="2"]')?.textContent).toBe("יומיים");
    fireEvent.change(days, { target: { value: "7" } });
    await act(async () => fireEvent.click(screen.getByTestId("orders-settings-save")));
    expect(api.put.mock.calls[0][1]).toMatchObject({ custom_requests: true, custom_lead_days: 7 });
  });

  it("English reads the same switch", () => {
    render(wrap(<OrderSettingsCard settings={{ ...SETTINGS, custom_requests: true }} onSaved={() => {}} />, en));
    expect(screen.getByText("Take custom requests, like an event cake or a tray to order")).toBeTruthy();
    expect(screen.getByTestId("orders-custom-panel")).toBeTruthy();
  });
});
