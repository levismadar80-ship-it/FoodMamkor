/**
 * MEH-4622 (Sapir 11/12) — the picked card on the phone map: open now, live
 * offers, one WhatsApp / call button, the heart. Real he.json, pinned clock.
 * Each part on its own data, nothing without it (0 / 1 / many offers).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const authState = { user: null };
vi.mock("@/lib/auth-context", () => ({ useAuth: () => authState }));
vi.mock("@/components/FavoriteButton", () => ({
  default: ({ producerId }) => <button type="button" data-testid="favorite-stub">{String(producerId)}</button>,
}));
const track = vi.fn();
vi.mock("@/lib/contact-tracking", () => ({ trackPrimaryCtaClick: (...a) => track(...a) }));

import MapPickedCardExtras, { MapPickedCardActions, pickedCardContact } from "@/app/[locale]/map/components/MapPickedCardExtras";

// Thursday 10 Dec 2026, Israel (UTC+2).
const at = (hhmm) => new Date(`2026-12-10T${hhmm}:00+02:00`);
const base = { id: "p1", name: "פרי טבע", opening_hours: "Sun-Thu 09:00-19:00, Fri 08:00-14:00" };

const show = (producer, location = null) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <MapPickedCardExtras producer={producer} location={location} />
      <MapPickedCardActions producer={producer} />
    </NextIntlClientProvider>,
  );

describe("MapPickedCardExtras", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    authState.user = null;
    track.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  it("open now: «פתוח עכשיו · עד 19:00»", () => {
    vi.setSystemTime(at("10:00"));
    show(base);
    expect(screen.getByTestId("map-picked-open-status").textContent).toBe("פתוח עכשיו · עד 19:00");
  });

  it("the last hour: «נסגר בקרוב»", () => {
    vi.setSystemTime(at("18:30"));
    show(base);
    expect(screen.getByTestId("map-picked-open-status").textContent).toBe("נסגר בקרוב · ב־19:00");
  });

  it("closed: when it opens, with the day's name", () => {
    vi.setSystemTime(at("20:00"));
    show(base);
    expect(screen.getByTestId("map-picked-open-status").textContent).toBe("סגור · נפתח מחר ב־8:00");
  });

  it("closed until another weekday", () => {
    vi.setSystemTime(at("20:00"));
    show({ ...base, opening_hours: "Sun 09:00-12:00" });
    expect(screen.getByTestId("map-picked-open-status").textContent).toBe("סגור · נפתח ביום ראשון ב־9:00");
  });

  it("the same weekday a week on: «בשבוע הבא»", () => {
    vi.setSystemTime(at("13:00"));
    show({ ...base, opening_hours: "Thu 09:00-12:00" });
    expect(screen.getByTestId("map-picked-open-status").textContent).toBe("סגור · נפתח ביום חמישי בשבוע הבא ב־9:00");
  });

  it("no place to walk into (delivery only): no open/closed line", () => {
    vi.setSystemTime(at("10:00"));
    show({ ...base, has_physical_location: false });
    expect(screen.queryByTestId("map-picked-open-status")).toBeNull();
  });

  it("review 12/12: open until midnight is not «closing soon» at 20:00", () => {
    vi.setSystemTime(at("20:00"));
    show({ ...base, opening_hours: "Sun-Sat 18:00-00:00" });
    expect(screen.getByTestId("map-picked-open-status").textContent).toBe("פתוח עכשיו · עד 24:00");
  });

  it("review 12/12: 24/7 says «פתוח עכשיו» with no closing time", () => {
    vi.setSystemTime(at("23:30"));
    show({ ...base, opening_hours: "Sun-Sat 00:00-24:00" });
    expect(screen.getByTestId("map-picked-open-status").textContent).toBe("פתוח עכשיו");
  });

  it("review 12/12: a tapped market stand shows the stand's hours, not the shop's", () => {
    vi.setSystemTime(at("10:00"));
    show(base, { kind: "market_stand", opening_hours: "Fri 08:00-13:00" });
    expect(screen.getByTestId("map-picked-open-status").textContent).toBe("סגור · נפתח מחר ב־8:00");
  });

  // Sapir 1/1/2027 (option A): a pickup point with days says when in its own
  // green line, so the open-now line would repeat the same hours.
  it("a pickup point with pickup days: no open-now line", () => {
    vi.setSystemTime(at("10:00"));
    show(base, { kind: "pickup", opening_hours: "Fri 08:00-13:00", pickup_days: ["שישי"] });
    expect(screen.queryByTestId("map-picked-open-status")).toBeNull();
  });

  it("no hours: no status line", () => {
    vi.setSystemTime(at("10:00"));
    show({ ...base, opening_hours: null });
    expect(screen.queryByTestId("map-picked-open-status")).toBeNull();
  });

  it("offers: none → no tags; one; many", () => {
    vi.setSystemTime(at("10:00"));
    const { unmount } = show(base);
    expect(screen.queryByTestId("map-picked-deals")).toBeNull();
    unmount();

    const one = show({ ...base, has_open_group_buy: true });
    expect(screen.getByTestId("map-picked-deal-group-buy").textContent).toBe("קבוצת רכישה · אפשר להצטרף");
    expect(screen.queryByTestId("map-picked-deal-event")).toBeNull();
    one.unmount();

    show({
      ...base,
      has_open_group_buy: true,
      has_upcoming_event: true,
      active_offer: { offer_type: "custom", headline: "מבצע סוף שבוע" },
    });
    expect(screen.getByTestId("offer-chip")).toHaveTextContent("מבצע סוף שבוע");
    expect(screen.getByTestId("map-picked-deal-group-buy")).toBeTruthy();
    expect(screen.getByTestId("map-picked-deal-event").textContent).toBe("אירוע בקרוב");
  });

  it("WhatsApp: one button with the greeting, and the click is counted", () => {
    vi.setSystemTime(at("10:00"));
    show({ ...base, phone: "050-1234567", primary_contact_method: "whatsapp" });
    const a = screen.getByTestId("map-picked-contact-whatsapp");
    expect(a.getAttribute("href")).toMatch(/^https:\/\/wa\.me\/972501234567\?text=/);
    // Sapir 21/12: the word under the icon is its name; the long text is the tooltip.
    expect(a.textContent).toBe("וואטסאפ");
    expect(a.getAttribute("title")).toBe("שליחת הודעה בוואטסאפ לפרי טבע");
    fireEvent.click(a);
    expect(track).toHaveBeenCalledWith("p1", "whatsapp");
    expect(screen.queryByTestId("map-picked-contact-phone")).toBeNull();
  });

  it("phone: a call button", () => {
    vi.setSystemTime(at("10:00"));
    show({ ...base, phone: "03-5551234", primary_contact_method: "phone" });
    const call = screen.getByTestId("map-picked-contact-phone");
    expect(call.getAttribute("href")).toBe("tel:035551234");
    expect(call.textContent).toBe("התקשרו");
    expect(call.getAttribute("title")).toBe("חיוג לפרי טבע");
  });

  it("a chosen channel with no link: no contact button", () => {
    vi.setSystemTime(at("10:00"));
    expect(pickedCardContact({ ...base, primary_contact_method: "whatsapp" })).toBeNull();
    expect(pickedCardContact({ ...base, primary_contact_method: "instagram" })).toBeNull();
  });

  // Sapir 21/12 («רק את הכפתור הראשי שהם בחרו», «זה אחיד»): the business's own
  // main channel, whatever it is, with the business page's word for it.
  it.each([
    ["website", { website: "https://shop.example" }, "אתר", /^https:\/\/shop\.example/],
    ["email", { contact_email: "hi@shop.example" }, "מייל", /^mailto:hi@shop\.example$/],
    ["external_order", { external_order_form: "https://forms.example/x" }, "טופס הזמנות", /^https:\/\/forms\.example\/x$/],
    ["instagram", { instagram: "pritevaa" }, "אינסטגרם", /instagram\.com\/pritevaa/],
    ["facebook", { facebook: "https://facebook.com/pritevaa" }, "פייסבוק", /^https:\/\/facebook\.com\/pritevaa$/],
    ["reservation", { reservation_url: "https://book.example/t" }, "הזמנת מקום", /^https:\/\/book\.example\/t$/],
  ])("main channel %s: one column with its word, and no WhatsApp beside it", (method, fields, word, href) => {
    vi.setSystemTime(at("10:00"));
    show({ ...base, phone: "0501234567", primary_contact_method: method, ...fields });
    const a = screen.getByTestId(`map-picked-contact-${method}`);
    expect(a.textContent).toBe(word);
    expect(a.getAttribute("href")).toMatch(href);
    expect(screen.queryByTestId("map-picked-contact-whatsapp")).toBeNull();
  });

  it.each(["website", "instagram", "facebook"])("does not substitute WhatsApp for %s when the list omits the link", (method) => {
    show({ ...base, primary_contact_method: method, phone: "0501234567" });
    expect(screen.queryByTestId("map-picked-contact-whatsapp")).toBeNull();
    expect(screen.queryByTestId("map-picked-contact-phone")).toBeNull();
  });

  it("Sapir 21/12: part splits the contact (first column) from the heart (last)", () => {
    vi.setSystemTime(at("10:00"));
    const p = { ...base, phone: "050-1234567", primary_contact_method: "whatsapp" };
    const wrap = (part) =>
      render(
        <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
          <MapPickedCardActions producer={p} part={part} />
        </NextIntlClientProvider>,
      );
    const { unmount } = wrap("contact");
    expect(screen.getByTestId("map-picked-contact-whatsapp")).toBeTruthy();
    expect(screen.queryByTestId("map-picked-heart")).toBeNull();
    unmount();
    wrap("save");
    expect(screen.queryByTestId("map-picked-contact-whatsapp")).toBeNull();
    expect(screen.getByTestId("map-picked-heart")).toBeTruthy();
  });

  it("Sapir 20/12: no open line and no offers → no extras row at all (the heart lives in the action row)", () => {
    vi.setSystemTime(at("10:00"));
    show({ id: "p2", name: "בלי שעות", phone: "050-1234567", primary_contact_method: "whatsapp" });
    expect(screen.queryByTestId("map-picked-extras")).toBeNull();
    expect(screen.getByTestId("map-picked-contact-whatsapp")).toBeTruthy();
    expect(screen.getByTestId("map-picked-heart")).toBeTruthy();
  });

  it("the heart: there for a guest, gone for the business's own owner", () => {
    vi.setSystemTime(at("10:00"));
    const { unmount } = show(base);
    expect(screen.getByTestId("favorite-stub").textContent).toBe("p1");
    unmount();
    authState.user = { producer_id: "p1" };
    show(base);
    expect(screen.queryByTestId("map-picked-heart")).toBeNull();
  });
});
