// @ts-check
// MEH-4389 step 2ד: the buyer's side of a custom request. The row after the
// products shows only when the business takes them and never on her own page;
// the form sends a day, guests, text and the phone proof to
// /product-orders/custom; the status page names it and shows no «0 ₪».
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { pickDate } from "./helpers/pick-date";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("@/i18n/navigation", async () => ({ Link: (await import("next/link")).default, useRouter: () => ({ push }) }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn(), get: () => Promise.resolve({ data: [] }) } }));
const auth = vi.hoisted(() => ({ value: /** @type {any} */ (null) }));
vi.mock("@/lib/auth-context", () => ({ useOptionalAuth: () => auth.value }));
vi.mock("next/dynamic", async () => ({
  default: (await import("./helpers/real-dynamic")).realDynamic(),
}));

vi.mock("@/components/ui/window-chunk", () => ({ windowChunk: (load) => load, WindowLoading: () => null }));
import { takeOrderSent } from "@/lib/order-sent-mark";
import api from "@/lib/api";
import CustomRequestRow from "@/components/public/CustomRequestRow";
import { customDayBounds, customRequestBody } from "@/lib/custom-request";
import { addDays } from "@/lib/order-date";
import { statusView } from "@/lib/buyer-order";
import { showReal } from "./helpers/real-dynamic";
import CustomRequestSheet from "@/components/public/CustomRequestSheet";

showReal({ CustomRequestSheet });

const PRODUCER = "7e57a6f0-0000-4000-8000-000000000007";
const ORDER = "0c000000-0000-4000-8000-00000000000c";
const TOKEN = "t".repeat(43);
const KEY = "0d000000-0000-4000-8000-00000000000d";
const LEAD = 3;

/** @param {any} ui */
const wrap = (ui) => (
  <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">{ui}</NextIntlClientProvider>
);

/** @param {Record<string, any>} over */
const producer = (over = {}) => ({ id: PRODUCER, name: "מאפיית הגבעה", custom_request_lead_days: LEAD, ...over });

describe("CustomRequestRow", () => {
  it("is absent when the business takes no custom requests", () => {
    render(wrap(<CustomRequestRow producer={producer({ custom_request_lead_days: null })} />));
    expect(screen.queryByTestId("custom-request-row")).toBeNull();
  });

  it("is absent on the business's own page", () => {
    render(wrap(<CustomRequestRow producer={producer()} hidden />));
    expect(screen.queryByTestId("custom-request-row")).toBeNull();
  });

  it("shows «משהו שלא ברשימה?», closed until she taps it", () => {
    render(wrap(<CustomRequestRow producer={producer()} />));
    expect(screen.getByTestId("custom-request-row").textContent).toContain("משהו שלא ברשימה?");
    expect(screen.queryByTestId("custom-request-sheet")).toBeNull();
    fireEvent.click(screen.getByTestId("custom-request-open"));
    expect(screen.getByTestId("custom-request-sheet")).toBeTruthy();
  });
});

describe("the custom request form", () => {
  beforeEach(() => {
    push.mockReset();
    vi.mocked(api.post).mockReset();
    auth.value = null;
  });

  it("MEH-4467: someone with an allergy is told to talk to the business here too", () => {
    render(wrap(<CustomRequestSheet producer={producer()} leadDays={LEAD} ways={["pickup"]} onClose={() => {}} />));
    expect(screen.getByTestId("order-sheet-allergy")).toBeInTheDocument();
  });

  it("MEH-4467: a line under the address asks for the apartment, floor and entry code", () => {
    render(wrap(<CustomRequestSheet producer={producer()} leadDays={LEAD} ways={["delivery"]} onClose={() => {}} />));
    expect(screen.getByTestId("custom-request-address-details")).toHaveAccessibleDescription(he.producer.detail.order_sheet.address_details_hint);
  });

  /** @param {Record<string, string>} values */
  const fill = (values) => {
    for (const [id, value] of Object.entries(values)) {
      if (id === "custom-request-day") pickDate(screen.getByTestId(id), value);
      else fireEvent.change(screen.getByTestId(id), { target: { value } });
    }
  };
  const open = () => {
    render(wrap(<CustomRequestRow producer={producer()} menu={null} />));
    fireEvent.click(screen.getByTestId("custom-request-open"));
  };

  it("a signed-in buyer with a verified phone sends with no code, and a photo can be attached", async () => {
    auth.value = { user: { name: "דנה לוי", phone: "972501234567", phone_verified: true } };
    vi.mocked(api.post).mockResolvedValue({ data: { id: ORDER, status_token: TOKEN } });
    open();
    expect(screen.getByTestId("review-photo-input")).toBeTruthy();
    fill({ "custom-request-day": customDayBounds(LEAD).min, "custom-request-guests": "8", "custom-request-text": "מגש פירות לשמונה" });
    fireEvent.submit(screen.getByTestId("custom-request-sheet"));
    await waitFor(() => expect(push).toHaveBeenCalled());
    const sent = vi.mocked(api.post).mock.calls.find(([url]) => url === "/product-orders/custom")?.[1];
    expect(sent).toMatchObject({ code: null, customer_name: "דנה לוי", guests: 8 });
    expect(vi.mocked(api.post).mock.calls.some(([url]) => url === "/product-orders/phone-code")).toBe(false);
  });

  it("MEH-4467: an unverified phone on the account is filled in too, with the code step", () => {
    auth.value = { user: { name: "דנה לוי", phone: "972501234567", phone_verified: false } };
    open();
    expect(screen.getByTestId("order-sheet-phone").value).toContain("501234567");
    expect(screen.getByTestId("order-sheet-send-code")).toBeTruthy();
  });

  it("MEH-4467: an unverified account is read again once when the form opens, a verified one is not", () => {
    const refreshUser = vi.fn(async () => {});
    auth.value = { user: { id: "u-1", name: "דנה לוי", phone: "972501234567", phone_verified: false }, refreshUser };
    const { unmount } = render(wrap(<CustomRequestSheet producer={producer()} leadDays={LEAD} ways={["pickup"]} onClose={() => {}} />));
    expect(refreshUser).toHaveBeenCalledTimes(1);
    unmount();
    auth.value = { user: { ...auth.value.user, phone_verified: true }, refreshUser };
    render(wrap(<CustomRequestSheet producer={producer()} leadDays={LEAD} ways={["pickup"]} onClose={() => {}} />));
    expect(refreshUser).toHaveBeenCalledTimes(1);
  });

  it("MEH-4467: a sign-in that resolves after the form opened still fills her name and phone, and keeps what she typed", () => {
    const { rerender } = render(wrap(<CustomRequestSheet producer={producer()} leadDays={LEAD} ways={["pickup"]} onClose={() => {}} />));
    fireEvent.change(screen.getByTestId("custom-request-name"), { target: { value: "דנה" } });
    auth.value = { user: { name: "דנה לוי", phone: "972501234567", phone_verified: true } };
    rerender(wrap(<CustomRequestSheet producer={producer()} leadDays={LEAD} ways={["pickup"]} onClose={() => {}} />));
    expect(screen.getByTestId("custom-request-name").value).toBe("דנה");
    expect(screen.getByTestId("custom-request-sheet").querySelector("input[type=tel]").value).toContain("501234567");
  });

  it("sends day, guests, text and the code, and lands on the status page", async () => {
    vi.mocked(api.post).mockImplementation(async (url) => {
      if (url === "/product-orders/phone-code") return { data: {} };
      return { data: { id: ORDER, status_token: TOKEN } };
    });
    render(wrap(<CustomRequestRow producer={producer()} />));
    fireEvent.click(screen.getByTestId("custom-request-open"));
    const day = customDayBounds(LEAD).min;
    pickDate(screen.getByTestId("custom-request-day"), day);
    fireEvent.change(screen.getByTestId("custom-request-guests"), { target: { value: "40" } });
    fireEvent.change(screen.getByTestId("custom-request-text"), { target: { value: "עוגת שוקולד ליום הולדת" } });
    fireEvent.change(screen.getByTestId("custom-request-name"), { target: { value: "דנה לוי" } });
    fireEvent.change(screen.getByTestId("order-sheet-phone"), { target: { value: "0501234567" } });
    fireEvent.click(screen.getByTestId("order-sheet-send-code"));
    fireEvent.change(await screen.findByTestId("order-sheet-code"), { target: { value: "123456" } });
    fireEvent.submit(screen.getByTestId("custom-request-sheet"));
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/order/${ORDER}#t=${TOKEN}`));
    expect(takeOrderSent(ORDER)).toBe(true); // the order page opens its flower once
    const sent = vi.mocked(api.post).mock.calls.find(([url]) => url === "/product-orders/custom")?.[1];
    expect(sent).toMatchObject({ producer_id: PRODUCER, day, guests: 40, code: "123456", fulfilment: "pickup", customer_name: "דנה לוי", image_url: null });
  });

  it("shows the server's words when the day is refused", async () => {
    vi.mocked(api.post).mockRejectedValue({ response: { status: 409, data: { detail: "בית העסק סגור ביום הזה. צריך לבחור יום אחר" } } });
    render(wrap(<CustomRequestRow producer={producer()} />));
    fireEvent.click(screen.getByTestId("custom-request-open"));
    fireEvent.submit(screen.getByTestId("custom-request-sheet"));
    expect(await screen.findByText("בית העסק סגור ביום הזה. צריך לבחור יום אחר")).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
  });

  it("groups the form in three named parts: the request, then day and way, then contact", () => {
    open();
    const parts = ["what", "when", "contact"].map((part) => screen.getByTestId(`custom-request-section-${part}`));
    expect(parts.map((part) => part.querySelector("legend")?.textContent)).toEqual(["מה מבקשים", "מתי ואיך מקבלים", "איך חוזרים אליכם"]);
    expect(parts[0].contains(screen.getByTestId("custom-request-text"))).toBe(true);
    expect(parts[1].contains(screen.getByTestId("custom-request-day"))).toBe(true);
    expect(parts[2].contains(screen.getByTestId("custom-request-name"))).toBe(true);
  });

  it("shows a guest one link that says what the photo is for and to sign in first", () => {
    open();
    expect(screen.getByTestId("custom-request-photo-signin").textContent).toBe("קל יותר להראות בתמונה? היכנסו לחשבון כדי לצרף אותה");
    expect(screen.queryByTestId("review-photo-input")).toBeNull();
  });

  // MEH-4821 (Sapir 1/1/2027): the X closes; under the form there is only «send».
  it("ends with the send button alone, and what happens next and the privacy link under it", () => {
    open();
    const sheet = screen.getByTestId("custom-request-sheet");
    expect(within(sheet).getAllByRole("button", { name: "סגירה" })).toEqual([screen.getByTestId("custom-request-x")]);
    const send = screen.getByTestId("custom-request-send");
    for (const id of ["custom-request-after-send", "custom-request-privacy"]) {
      expect(send.compareDocumentPosition(screen.getByTestId(id)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(screen.getByTestId("custom-request-privacy-link")).toHaveAttribute("href", expect.stringContaining("/privacy"));
    expect(screen.getByTestId("order-sheet-phone-help").textContent).toBe("הקוד יגיע בוואטסאפ");
  });

  it("a guest's tap keeps what she wrote and sends her to sign in, back to this page", () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, pathname: "/en/producer/hagiva", search: "", assign });
    try {
      open();
      fill({ "custom-request-text": "עוגת שוקולד ליום הולדת", "custom-request-guests": "12", "custom-request-name": "דנה" });
      fireEvent.click(screen.getByTestId("custom-request-photo-signin"));
      expect(assign).toHaveBeenCalledWith(`/en/login?redirect=${encodeURIComponent("/en/producer/hagiva")}`);
      const stored = JSON.parse(sessionStorage.getItem("pending_action") ?? "null");
      expect(stored).toMatchObject({ type: "custom_request", producerId: PRODUCER, data: { text: "עוגת שוקולד ליום הולדת", guests: "12", name: "דנה" } });
      expect(stored.data).not.toHaveProperty("code");
    } finally {
      vi.unstubAllGlobals();
      sessionStorage.clear();
    }
  });

  /** @param {Record<string, any>} intent */
  const backFromSignIn = (intent) => {
    sessionStorage.setItem("pending_action", JSON.stringify({ type: "custom_request", producerId: PRODUCER, scrollY: 0, at: Date.now(), data: {}, ...intent }));
    auth.value = { user: { name: "דנה לוי" } };
    render(wrap(<CustomRequestRow producer={producer()} />));
  };

  it("back from sign-in, the form opens by itself with her draft and an upload button", () => {
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    try {
      backFromSignIn({ scrollY: 640, data: { text: "מגש פירות לארבעים", guests: "40" } });
      expect(screen.getByTestId("custom-request-sheet")).toBeTruthy();
      expect(/** @type {HTMLTextAreaElement} */ (screen.getByTestId("custom-request-text")).value).toBe("מגש פירות לארבעים");
      expect(/** @type {HTMLInputElement} */ (screen.getByTestId("custom-request-guests")).value).toBe("40");
      expect(screen.getByTestId("review-photo-input")).toBeTruthy();
      expect(scrollTo).toHaveBeenCalledWith({ top: 640 });
      expect(sessionStorage.getItem("pending_action")).toBeNull();
    } finally {
      scrollTo.mockRestore();
      sessionStorage.clear();
    }
  });

  it("an intent older than half an hour does not open the form", () => {
    try {
      backFromSignIn({ at: Date.now() - 31 * 60 * 1000 });
      expect(screen.queryByTestId("custom-request-sheet")).toBeNull();
    } finally {
      sessionStorage.clear();
    }
  });

  it("an intent for another business does not open this one's form", () => {
    try {
      backFromSignIn({ producerId: "other" });
      expect(screen.queryByTestId("custom-request-sheet")).toBeNull();
    } finally {
      sessionStorage.clear();
    }
  });

  it("a signed-in buyer's photo uploads through /upload/person-photo/orders and shows with a remove button", async () => {
    auth.value = { user: { name: "דנה לוי" } };
    vi.mocked(api.post).mockResolvedValue({ data: { url: "https://res.cloudinary.com/x/image/upload/cake.jpg" } });
    open();
    expect(screen.getByRole("group", { name: "קל יותר להראות בתמונה? (לא חובה)" })).toContainElement(screen.getByTestId("review-photo-add"));
    const file = new File(["x"], "cake.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByTestId("review-photo-input"), { target: { files: [file] } });
    expect(screen.getByTestId("custom-request-send")).toBeDisabled(); // sent now, it would go without the photo
    fireEvent.click(await screen.findByTestId("review-photo-remove"));
    expect(screen.getByTestId("custom-request-send")).toBeEnabled();
    expect(screen.getByTestId("review-photo-add")).toBeTruthy();
    expect(vi.mocked(api.post).mock.calls[0][0]).toBe("/upload/person-photo/orders");
  });
});

describe("custom-request helpers", () => {
  it("bounds the day from the lead days to 180 days ahead, on the Israel calendar", () => {
    // 22:30 UTC on 1 Dec is already 2 Dec in Israel.
    const bounds = customDayBounds(LEAD, new Date("2026-12-01T22:30:00Z"));
    expect(bounds).toEqual({ min: "2026-12-05", max: addDays("2026-12-02", 180) });
  });

  it("sends the city and address for a delivery", () => {
    const body = customRequestBody({ producerId: PRODUCER, day: "2026-12-20", guests: "12", text: "מגש", fulfilment: "delivery", name: "דנה", phone: "050", city: " חיפה ", address: "הרצל 1", key: KEY });
    expect(body).toMatchObject({ fulfilment: "delivery", delivery_city: "חיפה", delivery_address: "הרצל 1" });
  });

  it("sends no address for a pickup and trims what she typed", () => {
    const body = customRequestBody({ producerId: PRODUCER, day: "2026-12-20", guests: "12", text: "  מגש  ", fulfilment: "pickup", name: " דנה ", phone: "050", city: "חיפה", address: "הרצל 1", key: KEY });
    expect(body).toMatchObject({ guests: 12, text: "מגש", customer_name: "דנה", delivery_city: null, delivery_address: null, code: null });
  });
});

describe("the status page of a custom request", () => {
  const base = { status: "pending", fulfilment: "pickup", is_custom: true, unpriced: true, can_cancel: true };

  it("says the business will send a price, and shows no amount while pending", () => {
    const view = statusView(base);
    expect(view.headline).toBe("sent_custom");
    expect(view.toPay).toBe(false);
  });

  it("shows the amount once she accepted a price", () => {
    expect(statusView({ ...base, status: "confirmed", unpriced: false }).toPay).toBe(true);
  });

  it("leaves an ordinary order as it was", () => {
    const view = statusView({ ...base, is_custom: false, unpriced: false });
    expect(view.headline).toBe("sent");
    expect(view.toPay).toBe(true);
  });
});
