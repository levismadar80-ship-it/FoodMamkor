// MEH-3680 — a signed-in buyer whose phone is verified orders without a code.
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";

const { push, auth } = vi.hoisted(() => ({ push: vi.fn(), auth: { value: null } }));
vi.mock("@/i18n/navigation", async () => ({ Link: (await import("next/link")).default, useRouter: () => ({ push }) }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn(), get: (url) => url === "/cities" ? Promise.resolve({ data: [] }) : Promise.reject(new Error("offline")) } }));
vi.mock("@/lib/auth-context", () => ({ useOptionalAuth: () => auth.value }));

import api from "@/lib/api";
import OrderSheet, { forgetOrderDrafts } from "@/components/public/OrderSheet";
import { forgetPersonalStorage } from "@/lib/browser-storage";
import { readSavedDeliveryAddress, saveDeliveryAddress } from "@/lib/saved-delivery-address";
import { PreviewModeProvider } from "@/lib/preview-mode";
import { orderBody, sameIlPhone } from "@/lib/order-sheet";

const PRODUCER = "7e57a6f0-0000-4000-8000-000000000007";
const BREAD = "0a000000-0000-4000-8000-00000000000a";
const ORDER = "0c000000-0000-4000-8000-00000000000c";
const TOKEN = "t".repeat(43);
const START = "2026-11-20T08:00:00Z";
const MENU = {
  producer_id: PRODUCER,
  min_order_agorot: null,
  cancel_cutoff_hours: 12,
  lead_time_hours: 0,
  business_id_number: "512345679",
  products: [{
    id: BREAD, name: "חלה", image_url: null, price_min_agorot: 2800, price_max_agorot: 2800,
    price_unit: "unit", price_is_estimate: false, in_stock: true, contains_alcohol: false,
  }],
  slots: [{ start: START, end: "2026-11-20T09:00:00Z", fulfilment: "pickup", alcohol_ok: true }],
};
const QUOTE = { subtotal_agorot: 2800, delivery_fee_agorot: 0, total_agorot: 2800, has_estimate: false };
const user = (over = {}) => ({ user: { name: "דנה לוי", phone: "+972501234567", phone_verified: true, ...over } });

function renderSheet(menu = MENU) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderSheet producer={{ id: PRODUCER }} menu={menu} picks={{ [BREAD]: 1 }} onClose={() => {}} />
    </NextIntlClientProvider>,
  );
}

describe("sameIlPhone", () => {
  it("matches one mobile in every notation and nothing else", () => {
    expect(sameIlPhone("050-123-4567", "+972501234567")).toBe(true);
    expect(sameIlPhone("972501234567", "0501234567")).toBe(true);
    expect(sameIlPhone("0501234568", "0501234567")).toBe(false);
    expect(sameIlPhone("", "")).toBe(false);
    expect(sameIlPhone("031234567", "031234567")).toBe(false);
  });
});

describe("orderBody", () => {
  it("sends a code only when there is one", () => {
    const base = {
      producerId: PRODUCER, picks: { [BREAD]: 1 }, fulfilment: /** @type {const} */ ("pickup"), slotStart: START,
      name: "דנה", phone: "0501234567", city: "", address: "", note: "", ageDeclared: false, key: "k",
    };
    expect(orderBody({ ...base, code: "" })).not.toHaveProperty("code");
    expect(orderBody({ ...base, code: " 123456 " }).code).toBe("123456");
  });
});

describe("OrderSheet for a signed-in buyer", () => {
  beforeEach(() => {
    forgetOrderDrafts();
    vi.mocked(api.post).mockReset();
    vi.mocked(api.post).mockImplementation(async (url) =>
      url === "/product-orders/quote" ? { data: QUOTE } : { data: { id: ORDER, status_token: TOKEN } },
    );
    push.mockReset();
    auth.value = null;
  });

  it.each(["+972501234567", "00972501234567"])("fills her verified phone and sends %s without a code or invalid-number error", async (phone) => {
    auth.value = user();
    renderSheet();
    expect(screen.getByTestId("order-sheet-name").value).toBe("דנה לוי");
    const field = screen.getByTestId("order-sheet-phone");
    expect(field.value).toBe("+972501234567");
    fireEvent.change(field, { target: { value: phone } });
    fireEvent.blur(field);
    expect(field).not.toHaveAttribute("aria-invalid");
    expect(screen.queryByText(he.error.api.order_destination_bad_phone)).toBeNull();
    expect(screen.queryByTestId("order-sheet-send-code")).toBeNull();
    expect(screen.queryByTestId("order-sheet-code")).toBeNull();
    await waitFor(() => expect(screen.getByTestId("order-sheet-send").disabled).toBe(false));
    fireEvent.submit(screen.getByTestId("order-sheet"));
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/order/${ORDER}#t=${TOKEN}`));
    const sent = vi.mocked(api.post).mock.calls.find(([url]) => url === "/product-orders")[1];
    expect(sent).not.toHaveProperty("code");
    expect(sent).toMatchObject({ phone, customer_name: "דנה לוי" });
    expect(api.post).not.toHaveBeenCalledWith("/product-orders/phone-code", expect.anything());
  });

  it("brings the code step back when she types another phone", () => {
    auth.value = user();
    renderSheet();
    fireEvent.change(screen.getByTestId("order-sheet-phone"), { target: { value: "0529999999" } });
    expect(screen.getByTestId("order-sheet-send-code")).toBeTruthy();
  });

  it("keeps the same phone field when the code step comes and goes, so focus stays", () => {
    auth.value = user();
    renderSheet();
    const field = screen.getByTestId("order-sheet-phone");
    fireEvent.change(field, { target: { value: "050123456" } });
    expect(screen.getByTestId("order-sheet-send-code")).toBeTruthy();
    fireEvent.change(field, { target: { value: "0501234567" } });
    expect(screen.queryByTestId("order-sheet-send-code")).toBeNull();
    expect(screen.getByTestId("order-sheet-phone")).toBe(field);
  });

  it("asks for a code after the server refuses the codeless send", async () => {
    auth.value = user();
    vi.mocked(api.post).mockImplementation(async (url) => {
      if (url === "/product-orders/quote") return { data: QUOTE };
      throw { response: { status: 422, data: { detail: "צריך לאשר את הטלפון בקוד. אפשר לבקש אותו בכפתור ליד מספר הטלפון" } } };
    });
    renderSheet();
    await waitFor(() => expect(screen.getByTestId("order-sheet-send").disabled).toBe(false));
    fireEvent.submit(screen.getByTestId("order-sheet"));
    expect(await screen.findByTestId("order-sheet-send-code")).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
  });

  it("fills the form when her account arrives after the sheet opened", () => {
    const view = renderSheet();
    expect(screen.getByTestId("order-sheet-name").value).toBe("");
    auth.value = user();
    view.rerender(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrderSheet producer={{ id: PRODUCER }} menu={MENU} picks={{ [BREAD]: 1 }} onClose={() => {}} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByTestId("order-sheet-name").value).toBe("דנה לוי");
    expect(screen.queryByTestId("order-sheet-send-code")).toBeNull();
  });

  // MEH-4821: with no code step there is no line under the phone, so who confirms is said by the button.
  it("says by the button that the business confirms, when nothing under the phone does", () => {
    auth.value = user();
    renderSheet();
    expect(screen.queryByTestId("order-sheet-phone-help")).toBeNull();
    expect(screen.getByTestId("order-sheet-after-send").textContent).toBe("לא משלמים עכשיו. בית העסק מאשר, ותקבלו הודעה בוואטסאפ.");
  });

  // MEH-4467: she typed the code in her dashboard after this page had loaded,
  // so the account in memory still reads «not verified».
  it("re-reads an unverified account once on opening, and a phone proved elsewhere then needs no code", async () => {
    const sheet = () => (
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrderSheet producer={{ id: PRODUCER }} menu={MENU} picks={{ [BREAD]: 1 }} onClose={() => {}} />
      </NextIntlClientProvider>
    );
    const refreshUser = vi.fn(async () => { auth.value = { ...user({ id: "u1" }), refreshUser }; });
    auth.value = { ...user({ id: "u1", phone: null, phone_verified: false }), refreshUser };
    const view = render(sheet());
    expect(refreshUser).toHaveBeenCalledTimes(1);
    view.rerender(sheet());
    expect(screen.getByTestId("order-sheet-phone").value).toBe("+972501234567");
    expect(screen.queryByTestId("order-sheet-send-code")).toBeNull();
    expect(refreshUser).toHaveBeenCalledTimes(1);
  });

  it("fills the name and the phone, and keeps the code step, when her phone is not verified (MEH-4467)", () => {
    auth.value = user({ phone_verified: false });
    renderSheet();
    expect(screen.getByTestId("order-sheet-name").value).toBe("דנה לוי");
    expect(screen.getByTestId("order-sheet-phone").value).toBe("+972501234567");
    expect(screen.getByTestId("order-sheet-send-code")).toBeTruthy();
  });

  it("starts empty with the code step for a guest", () => {
    renderSheet();
    expect(screen.getByTestId("order-sheet-name").value).toBe("");
    expect(screen.getByTestId("order-sheet-send-code")).toBeTruthy();
  });
});

describe("OrderSheet after a phone proved with a code", () => {
  beforeEach(() => {
    forgetOrderDrafts();
    vi.mocked(api.post).mockReset();
    vi.mocked(api.post).mockImplementation(async (url) =>
      url === "/product-orders/quote" ? { data: QUOTE } : { data: { id: ORDER, status_token: TOKEN } },
    );
    push.mockReset();
  });

  /** @param {any} value */
  const sendWithCode = async (value) => {
    auth.value = value;
    renderSheet();
    fireEvent.change(screen.getByTestId("order-sheet-name"), { target: { value: "דנה לוי" } });
    fireEvent.change(screen.getByTestId("order-sheet-phone"), { target: { value: "0501234567" } });
    fireEvent.click(screen.getByTestId("order-sheet-send-code"));
    fireEvent.change(await screen.findByTestId("order-sheet-code"), { target: { value: "123456" } });
    await waitFor(() => expect(screen.getByTestId("order-sheet-send").disabled).toBe(false));
    fireEvent.submit(screen.getByTestId("order-sheet"));
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/order/${ORDER}#t=${TOKEN}`));
  };

  it("re-reads her account, which now holds the proved phone, so the next sheet asks no code", async () => {
    const refreshUser = vi.fn(async () => {});
    await sendWithCode({ user: { name: "דנה לוי", phone: null, phone_verified: false }, refreshUser });
    expect(refreshUser).toHaveBeenCalledTimes(2); // on opening, and after the code was spent
  });

  it("does not re-read the account of a buyer who sent with her verified phone", async () => {
    const refreshUser = vi.fn(async () => {});
    auth.value = { ...user(), refreshUser };
    renderSheet();
    await waitFor(() => expect(screen.getByTestId("order-sheet-send").disabled).toBe(false));
    fireEvent.submit(screen.getByTestId("order-sheet"));
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(refreshUser).not.toHaveBeenCalled();
  });
});

describe("OrderSheet saved delivery address", () => {
  const deliveryMenu = { ...MENU, slots: MENU.slots.map((slot) => ({ ...slot, fulfilment: "delivery" })) };
  const account = "verified-test-account";
  const destination = { city: "חיפה", address: "הזית 10" };
  const typeDestination = () => {
    fireEvent.change(screen.getByTestId("order-sheet-city"), { target: { value: destination.city } });
    fireEvent.change(screen.getByTestId("order-sheet-address"), { target: { value: destination.address } });
  };

  beforeEach(() => {
    localStorage.clear();
    forgetOrderDrafts();
    push.mockReset();
    auth.value = user({ id: account });
    vi.mocked(api.post).mockReset();
    vi.mocked(api.post).mockImplementation(async (url) =>
      url === "/product-orders/quote" ? { data: QUOTE } : { data: { id: ORDER, status_token: TOKEN } },
    );
  });

  it.each([false, true])("persists only after a successful request with opt-in = %s", async (optIn) => {
    renderSheet(deliveryMenu);
    expect(screen.queryByTestId("order-sheet-save-address")).toBeNull();
    typeDestination();
    const consent = screen.getByTestId("order-sheet-save-address");
    expect(consent).not.toBeChecked();
    if (optIn) fireEvent.click(consent);
    expect(readSavedDeliveryAddress(account)).toBeNull();
    await waitFor(() => expect(screen.getByTestId("order-sheet-send")).toBeEnabled());
    fireEvent.submit(screen.getByTestId("order-sheet"));
    await waitFor(() => expect(push).toHaveBeenCalledOnce());
    expect(readSavedDeliveryAddress(account)).toEqual(optIn ? destination : null);
  });

  it("MEH-4467: the delivery details go out and are saved as part of the address, and come back once", async () => {
    const { unmount } = renderSheet(deliveryMenu);
    typeDestination();
    fireEvent.change(screen.getByTestId("order-sheet-address-details"), { target: { value: "דירה 3, קוד 1234#" } });
    fireEvent.click(screen.getByTestId("order-sheet-save-address"));
    await waitFor(() => expect(screen.getByTestId("order-sheet-send")).toBeEnabled());
    fireEvent.submit(screen.getByTestId("order-sheet"));
    await waitFor(() => expect(push).toHaveBeenCalledOnce());
    const full = `${destination.address}, דירה 3, קוד 1234#`;
    const [, sent] = vi.mocked(api.post).mock.calls.find(([url]) => url === "/product-orders");
    expect(sent.delivery_address).toBe(full);
    expect(sent).not.toHaveProperty("details");
    expect(readSavedDeliveryAddress(account)).toEqual({ ...destination, address: full });
    unmount();
    forgetOrderDrafts();
    renderSheet(deliveryMenu);
    fireEvent.change(screen.getByTestId("order-sheet-address-details"), { target: { value: "ישן" } });
    fireEvent.click(screen.getByTestId("order-sheet-use-saved-address"));
    expect(screen.getByTestId("order-sheet-address")).toHaveValue(full);
    expect(screen.getByTestId("order-sheet-address-details")).toHaveValue("");
  });

  it("uses and deletes an account’s saved address only on request", async () => {
    saveDeliveryAddress(account, destination);
    const { unmount } = renderSheet(deliveryMenu);
    expect(screen.getByTestId("order-sheet-address")).toHaveValue("");
    // The button names the address it fills in, so she knows which one it is.
    expect(screen.getByTestId("order-sheet-use-saved-address").textContent).toContain("להשתמש בכתובת השמורה:");
    fireEvent.click(screen.getByTestId("order-sheet-use-saved-address"));
    expect(screen.getByTestId("order-sheet-address")).toHaveValue(destination.address);
    expect(screen.getByTestId("order-sheet-city")).toHaveValue(destination.city);
    expect(screen.getByText(he.producer.detail.order_sheet.delivery_city_only)).toBeVisible();
    expect(screen.getByTestId("order-sheet-address")).toHaveAccessibleDescription(
      he.producer.detail.order_sheet.delivery_city_only,
    );
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/product-orders/quote", expect.objectContaining({ delivery_city: destination.city })));
    for (const [url, payload] of vi.mocked(api.post).mock.calls) {
      if (url === "/product-orders/quote") {
        expect(payload).not.toHaveProperty("delivery_address");
        expect(JSON.stringify(payload)).not.toContain(destination.address);
      }
    }
    fireEvent.click(screen.getByTestId("order-sheet-remove-saved-address"));
    expect(screen.getByTestId("order-sheet-address")).toHaveValue(destination.address);
    expect(readSavedDeliveryAddress(account)).toBeNull();
    // The store tells the open sheet: the offer goes away without a reopen.
    expect(screen.queryByTestId("order-sheet-use-saved-address")).toBeNull();
    unmount();
    forgetOrderDrafts();
    renderSheet(deliveryMenu);
    expect(screen.queryByTestId("order-sheet-use-saved-address")).toBeNull();
  });

  it("does not expose another account’s address or offer persistent saving to guests or pickup", () => {
    saveDeliveryAddress("other-account", destination);
    let view = renderSheet(deliveryMenu);
    expect(screen.queryByTestId("order-sheet-use-saved-address")).toBeNull();
    view.unmount();
    auth.value = null;
    view = renderSheet(deliveryMenu);
    typeDestination();
    expect(screen.queryByTestId("order-sheet-save-address")).toBeNull();
    view.unmount();
    auth.value = user({ id: "other-account" });
    renderSheet();
    expect(screen.queryByTestId("order-sheet-use-saved-address")).toBeNull();
  });

  it("never offers or keeps an address on an order the owner adds for someone else", async () => {
    saveDeliveryAddress(account, destination);
    render(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <PreviewModeProvider manualOrder>
          <OrderSheet producer={{ id: PRODUCER }} menu={deliveryMenu} picks={{ [BREAD]: 1 }} onClose={() => {}} />
        </PreviewModeProvider>
      </NextIntlClientProvider>,
    );
    expect(screen.queryByTestId("order-sheet-use-saved-address")).toBeNull();
    typeDestination();
    expect(screen.queryByTestId("order-sheet-save-address")).toBeNull();
  });

  it("forgets every kept address on sign-out", () => {
    saveDeliveryAddress(account, destination);
    saveDeliveryAddress("other-account", destination);
    localStorage.setItem("unrelated", "1");
    forgetPersonalStorage();
    expect(readSavedDeliveryAddress(account)).toBeNull();
    expect(readSavedDeliveryAddress("other-account")).toBeNull();
    expect(localStorage.getItem("unrelated")).toBe("1");
  });

  it("resets consent after editing and does not save on a failed order", async () => {
    vi.mocked(api.post).mockImplementation(async (url) => {
      if (url === "/product-orders/quote") return { data: QUOTE };
      throw { response: { status: 409, data: { detail: "אין מקום במועד הזה" } } };
    });
    renderSheet(deliveryMenu);
    typeDestination();
    fireEvent.click(screen.getByTestId("order-sheet-save-address"));
    fireEvent.change(screen.getByTestId("order-sheet-address"), { target: { value: "הזית 12" } });
    expect(screen.getByTestId("order-sheet-save-address")).not.toBeChecked();
    fireEvent.click(screen.getByTestId("order-sheet-save-address"));
    await waitFor(() => expect(screen.getByTestId("order-sheet-send")).toBeEnabled());
    fireEvent.submit(screen.getByTestId("order-sheet"));
    await screen.findByText("אין מקום במועד הזה");
    expect(readSavedDeliveryAddress(account)).toBeNull();
  });
});
