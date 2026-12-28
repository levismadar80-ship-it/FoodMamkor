/**
 * MEH-4467 (Sapir 27/12) — the business card of a phone: name, facts, the
 * next pickup and the contact in one white card over the photo.
 *
 * States: 0 / 1 / 2 / 3 / 10 channels × site orders or not, «עוד» closed and
 * open; the clock line from a real slot only (today, tomorrow, a date, a
 * delivery, a business with no hour, full or failed menu); photo or none,
 * logo or none, the owner's own page; «להזמנה» on screen from the start.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, fireEvent, renderHook } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const NOW = new Date("2026-12-27T18:00:00Z"); // 20:00 in Israel
vi.mock("@/lib/use-israel-today", () => ({
  useNow: () => NOW,
  default: () => "2026-12-27",
}));
const tracked = vi.fn();
vi.mock("@/lib/contact-tracking", () => ({
  trackContactClick: (...a) => tracked(...a),
  trackPrimaryCtaClick: (...a) => tracked(...a),
}));

import ContactCard from "@/app/[locale]/producer/[id]/components/ContactCard";
import { firstSlot, useNextHandover } from "@/app/[locale]/producer/[id]/hooks/useNextHandover";

const wrapper = ({ children }) => (
  <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">{children}</NextIntlClientProvider>
);
const base = { id: 7, name: "משק הדוגמה", products: [{ id: 1, name: "דבש" }], takes_site_orders: true };
const two = { ...base, phone: "0501234567", primary_contact_method: "whatsapp" };
const ten = {
  ...two,
  instagram: "https://instagram.com/abc",
  website: "https://example.com",
  contact_email: "a@example.com",
  facebook: "https://facebook.com/abc",
  tiktok: "https://tiktok.com/@abc",
};
const card = (producer, next = { pending: false, text: "איסוף מחר, מ-08:00" }) =>
  render(<ContactCard producer={producer} inCard next={next} />, { wrapper });
const channels = () => screen.queryAllByTestId(/^contact-channel-/);

beforeEach(() => tracked.mockClear());

describe("site orders: the clock line and every channel; «להזמנה» from md, a pill on a phone", () => {
  it("two channels: bare circles beside the clock, the main one last", () => {
    card(two);
    const row = screen.getByTestId("next-handover-row");
    expect(row).toHaveTextContent("איסוף מחר, מ-08:00");
    const links = within(row).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("data-testid"))).toEqual(["contact-channel-phone", "site-order-contact"]);
    for (const a of links) expect(a).toHaveAttribute("aria-label");
    // The phone has the floating pill; from md the button opens the card.
    const cta = screen.getByTestId("site-order-cta");
    expect(cta).toHaveTextContent("להזמנה");
    expect(cta.parentElement.className).toBe("hidden md:block");
    expect(cta.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByTestId("primary-contact-button")).toBeNull();
  });

  it("one channel: one circle", () => {
    card({ ...base, instagram: "https://instagram.com/abc", primary_contact_method: "instagram" });
    expect(channels()).toHaveLength(0);
    expect(screen.getByTestId("site-order-contact")).toHaveAttribute("href", expect.stringContaining("instagram.com/abc"));
  });

  it("three channels people know: icons alone with a name for a screen reader, the main one first, and its click is counted", () => {
    card({ ...two, facebook: "https://facebook.com/abc" });
    expect(channels().map((c) => c.getAttribute("data-testid"))).toEqual([
      "contact-channel-whatsapp",
      "contact-channel-phone",
      "contact-channel-facebook",
    ]);
    expect(channels()[0]).toHaveTextContent("");
    expect(channels()[0]).toHaveAccessibleName("וואטסאפ");
    expect(screen.queryByTestId("contact-channels-more")).toBeNull();
    fireEvent.click(channels()[0]);
    expect(tracked).toHaveBeenCalledWith(7, "whatsapp");
  });

  it("a channel with no known icon in the row: every name is back", () => {
    card({ ...two, external_order_form: "https://forms.gle/abc" });
    expect(channels().map((link) => link.textContent).every(Boolean)).toBe(true);
  });

  it("many channels: three icons and «עוד»; open shows them all, with names; closed again, icons", () => {
    card(ten);
    const more = screen.getByTestId("contact-channels-more");
    expect(channels()).toHaveLength(3);
    expect(channels()[0]).toHaveTextContent("");
    expect(more).toHaveTextContent("עוד");
    fireEvent.click(more);
    expect(channels()).toHaveLength(7);
    expect(channels().map((link) => link.textContent).every(Boolean)).toBe(true);
    fireEvent.click(more);
    expect(channels()[0]).toHaveTextContent("");
  });

  it("no channel: the clock line alone; no channel and no slot: nothing on a phone, «להזמנה» from md", () => {
    const { unmount } = card(base);
    expect(screen.getByTestId("next-handover")).toBeInTheDocument();
    expect(within(screen.getByTestId("contact-card")).queryByRole("link")).toBeNull();
    unmount();
    card(base, { pending: false, text: null });
    expect(screen.getByTestId("contact-card").className).toContain("hidden md:block");
    expect(screen.getByTestId("site-order-cta")).toBeInTheDocument();
  });

  it("the menu on its way holds the line's height, without words", () => {
    card(two, { pending: true, text: null });
    const line = screen.getByTestId("next-handover");
    expect(line).toHaveTextContent("");
    expect(line.className).toContain("min-h-[1lh]");
  });

  it("reads as one of the facts: no divider above it, from the card's edge", () => {
    card(ten, { pending: false, text: "איסוף מחר, מ-08:00" });
    expect(screen.getByTestId("contact-card").className).not.toContain("border");
    expect(screen.getByTestId("next-handover-row").className).not.toContain("ps-");
  });

  it("no free slot: no line, the circles stay", () => {
    card(two, { pending: false, text: null });
    expect(screen.queryByTestId("next-handover")).toBeNull();
    expect(screen.getByTestId("site-order-contact")).toBeInTheDocument();
  });
});

describe("no site orders: the contact button stays", () => {
  it("a filled button and the other channels, no clock line", () => {
    card({ ...ten, takes_site_orders: false }, null);
    expect(screen.getByTestId("primary-contact-button")).toBeInTheDocument();
    expect(screen.queryByTestId("next-handover-row")).toBeNull();
    expect(channels()).toHaveLength(3);
  });

  it("no contact at all: nothing, so no line across the card", () => {
    card({ ...base, takes_site_orders: false }, null);
    expect(screen.queryByTestId("contact-card")).toBeNull();
  });
});

describe("the clock line comes from a real free slot", () => {
  const slot = (start, fulfilment = "pickup") => ({ start, fulfilment });
  const line = (menu, pending = false) => renderHook(() => useNextHandover({ menu, pending }), { wrapper }).result.current;

  it.each([
    ["today", "2026-12-27T19:00:00Z", "איסוף היום, מ-21:00"],
    ["tomorrow", "2026-12-28T06:00:00Z", "איסוף מחר, מ-08:00"],
    ["after midnight in Israel is tomorrow", "2026-12-27T22:30:00Z", "איסוף מחר, מ-00:30"],
    ["a later day", "2026-12-30T07:00:00Z", "איסוף יום רביעי 30.12, מ-09:00"],
  ])("%s", (_n, start, text) => {
    expect(line({ slots: [slot(start)] }).text).toBe(text);
  });

  it("a business that agrees the hour later shows a day and no hour", () => {
    expect(line({ time_mode: "day", slots: [slot("2026-12-28T06:00:00Z")] }).text).toBe("איסוף מחר");
  });

  it("the earliest pickup, not the first in the list, and before an earlier delivery", () => {
    const slots = [slot("2026-12-28T05:00:00Z", "delivery"), slot("2026-12-29T06:00:00Z"), slot("2026-12-28T06:00:00Z")];
    expect(firstSlot({ slots })).toEqual(slots[2]);
  });

  it("delivery only: the words of the delivery rows", () => {
    expect(line({ slots: [slot("2026-12-29T06:00:00Z", "delivery")] }).text).toBe("המשלוח הבא: יום שלישי 29.12");
  });

  it("no slots, or no menu: no words; pending only while it loads", () => {
    expect(line({ slots: [] })).toEqual({ pending: false, text: null });
    expect(line(null, true)).toEqual({ pending: true, text: null });
    expect(line(null)).toEqual({ pending: false, text: null });
  });
});
