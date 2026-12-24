// MEH-3684: a guest whose device proved the phone orders without a code step.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";

const { push, auth } = vi.hoisted(() => ({ push: vi.fn(), auth: { value: null } }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children }) => <a href={href}>{children}</a>, useRouter: () => ({ push }) }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn() } }));
vi.mock("@/lib/auth-context", () => ({ useOptionalAuth: () => auth.value }));

import api from "@/lib/api";
import CustomRequestSheet from "@/components/public/CustomRequestSheet";
import OrderSheet, { forgetOrderDrafts } from "@/components/public/OrderSheet";
import { PreviewModeProvider } from "@/lib/preview-mode";

const PRODUCER = "7e57a6f0-0000-4000-8000-000000000007";
const BREAD = "0a000000-0000-4000-8000-00000000000a";
const CREATED = { id: "0c000000-0000-4000-8000-00000000000c", status_token: "t".repeat(43) };
const START = "2026-11-20T08:00:00Z";
const MENU = {
  producer_id: PRODUCER, min_order_agorot: null, cancel_cutoff_hours: 12, lead_time_hours: 0, business_id_number: "512345678",
  products: [{
    id: BREAD, name: "חלה", image_url: null, price_min_agorot: 2800, price_max_agorot: 2800,
    price_unit: "unit", price_is_estimate: false, in_stock: true, contains_alcohol: false,
  }],
  slots: [{ start: START, end: "2026-11-20T09:00:00Z", fulfilment: "pickup", alcohol_ok: true }],
};
const QUOTE = { subtotal_agorot: 2800, delivery_fee_agorot: 0, total_agorot: 2800, has_estimate: false };
const KNOWN_URL = "/product-orders/phone-known";
const PHONE = "0501234567";
const REFUSED = { response: { status: 422, data: { detail: "צריך קוד" } } };

/** @param {{ known?: any, order?: any }} answers a function throws or returns the data */
function answer({ known = () => ({ known: true }), order = () => CREATED } = {}) {
  vi.mocked(api.post).mockImplementation(async (url, body) => {
    if (url === "/product-orders/quote") return { data: QUOTE };
    if (url === KNOWN_URL) return { data: await known(body) };
    return { data: order() };
  });
}

const wrap = (/** @type {any} */ sheet) =>
  render(<NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">{sheet}</NextIntlClientProvider>);
const order = <OrderSheet producer={{ id: PRODUCER }} menu={MENU} picks={{ [BREAD]: 1 }} onClose={() => {}} />;
const custom = <CustomRequestSheet producer={{ id: PRODUCER, name: "המאפייה" }} leadDays={3} ways={["pickup"]} onClose={() => {}} />;
const SHEETS = [["order", order], ["custom request", custom]];

const typePhone = (value = PHONE) => fireEvent.change(screen.getByTestId("order-sheet-phone"), { target: { value } });
const asked = () => vi.mocked(api.post).mock.calls.filter(([url]) => url === KNOWN_URL).map(([, body]) => body);
const codeStep = () => screen.queryByTestId("order-sheet-send-code");

beforeEach(() => {
  forgetOrderDrafts();
  vi.mocked(api.post).mockReset();
  push.mockReset();
  auth.value = null;
  answer();
});

describe.each(SHEETS)("the %s sheet for a guest", (_name, sheet) => {
  it("drops the code step once the server says this device proved the phone", async () => {
    wrap(sheet);
    expect(codeStep()).toBeTruthy();
    typePhone();
    await waitFor(() => expect(codeStep()).toBeNull());
    expect(asked()).toEqual([{ phone: PHONE }]);
  });

  it("asks nothing before the number is whole", () => {
    wrap(sheet);
    typePhone("050123");
    expect(asked()).toEqual([]);
    expect(codeStep()).toBeTruthy();
  });

  it("brings the code step back for another number", async () => {
    answer({ known: (/** @type {any} */ body) => ({ known: body.phone === PHONE }) });
    wrap(sheet);
    typePhone();
    await waitFor(() => expect(codeStep()).toBeNull());
    typePhone("0529999999");
    expect(codeStep()).toBeTruthy(); // at once, before the new answer
    await waitFor(() => expect(asked()).toHaveLength(2));
    expect(codeStep()).toBeTruthy();
  });

  it.each([
    ["not known", () => ({ known: false })],
    ["a failed request", () => { throw new Error("network"); }],
    ["an answer of another shape", () => ({ known: "yes" })],
  ])("keeps the code step on %s", async (_case, known) => {
    answer({ known });
    wrap(sheet);
    typePhone();
    await waitFor(() => expect(asked()).toHaveLength(1));
    // Let the answer reach the form before looking.
    await act(() => new Promise((done) => setTimeout(done, 0)));
    expect(codeStep()).toBeTruthy();
  });
});

describe("OrderSheet sending from a known device", () => {
  const fillAndSend = async () => {
    wrap(order);
    fireEvent.change(screen.getByTestId("order-sheet-name"), { target: { value: "דנה לוי" } });
    typePhone();
    await waitFor(() => expect(codeStep()).toBeNull());
    await waitFor(() => expect(screen.getByTestId("order-sheet-send")).toBeEnabled());
    fireEvent.submit(screen.getByTestId("order-sheet"));
  };

  it("sends the order with no code", async () => {
    await fillAndSend();
    await waitFor(() => expect(push).toHaveBeenCalledOnce());
    const sent = vi.mocked(api.post).mock.calls.find(([url]) => url === "/product-orders")?.[1];
    expect(sent).toMatchObject({ phone: PHONE });
    expect(sent).not.toHaveProperty("code");
  });

  it("shows the code step when the server refuses after all", async () => {
    answer({ order: () => { throw REFUSED; } });
    await fillAndSend();
    expect(await screen.findByTestId("order-sheet-send-code")).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
  });
});

describe("who is never asked about", () => {
  it("a signed-in buyer: her account answers, not the device", () => {
    auth.value = { user: { name: "דנה", phone: null, phone_verified: false } };
    wrap(order);
    typePhone();
    expect(asked()).toEqual([]);
    expect(codeStep()).toBeTruthy();
  });

  it("the owner adding an order for someone else", () => {
    wrap(<PreviewModeProvider manualOrder>{order}</PreviewModeProvider>);
    typePhone();
    expect(asked()).toEqual([]);
  });
});
