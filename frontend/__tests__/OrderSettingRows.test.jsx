/**
 * MEH-4821 (Sapir 01/01/2027) — the orders «הגדרות» tab as rows: each says what
 * is set now (0 / 1 / many), closed or open, from what is stored.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const load = vi.hoisted(() => ({ loadDestinations: vi.fn() }));
vi.mock("@/lib/order-destinations", async (real) => ({ ...(await real()), ...load }));
vi.mock("@/lib/product-orders", async (real) => ({ ...(await real()), saveWindows: vi.fn(async (rows) => rows) }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a> }));

import OrderDestinationsCard from "@/components/dashboard/orders/OrderDestinationsCard";
import OrderSettingsCard from "@/components/dashboard/orders/OrderSettingsCard";
import OrderWindowsCard from "@/components/dashboard/orders/OrderWindowsCard";

const wrap = (node) => render(<NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">{node}</NextIntlClientProvider>);
const state = (id) => screen.queryByTestId(`${id}-state`)?.textContent.replace(/[\u2066-\u2069]/g, "");
const SETTINGS = { enabled: true, business_id_number: "512345679", auto_confirm: false, slot_minutes: 60, lead_time_hours: 24, cancel_cutoff_hours: 24 };
const win = (weekday, over = {}) => ({ weekday, start_time: "08:00", end_time: "12:00", fulfilment: "pickup", ...over });
const hours = (windows, props = {}) => wrap(<OrderWindowsCard windows={windows} orderWindow={null} collapsed {...props} />);

beforeEach(() => vi.clearAllMocks());

describe("«הזמנות באתר»", () => {
  it.each([
    ["open, she approves", {}, "פתוח. אתם מאשרים כל הזמנה."],
    ["open, all approved by themselves", { auto_confirm: true, auto_confirm_slot_cap: 5 }, "פתוח. כל הזמנה מאושרת לבד."],
    ["a day order always waits for her", { auto_confirm: true, auto_confirm_slot_cap: 5, time_mode: "day" }, "פתוח. אתם מאשרים כל הזמנה."],
    ["closed", { enabled: false }, "סגור. לקוחות לא יכולים להזמין באתר."],
  ])("%s", (_, over, line) => {
    wrap(<OrderSettingsCard settings={{ ...SETTINGS, ...over }} onSaved={() => {}} collapsed />);
    expect(state("order-settings")).toBe(line);
  });

  it("says what is stored, not an edit she has not saved", () => {
    wrap(<OrderSettingsCard settings={SETTINGS} onSaved={() => {}} />);
    fireEvent.click(screen.getByRole("switch", { name: he.dashboard.producer.orders.settings.enabled }));
    expect(state("order-settings")).toBe("פתוח. אתם מאשרים כל הזמנה.");
  });
});

describe("«מתי מוסרים הזמנות»", () => {
  it.each([
    ["0", [], "עוד לא נקבעו שעות"],
    ["1", [win(0)], "איסוף עצמי: יום ראשון, 08:00–12:00"],
    ["2 on one day", [win(0), win(0, { start_time: "14:00", end_time: "16:00" })], "איסוף עצמי, יום אחד בשבוע"],
    ["2 days", [win(0), win(1)], "איסוף עצמי, יומיים בשבוע"],
    ["many, both kinds", [win(0), win(1), win(2, { fulfilment: "delivery" })], "איסוף עצמי ומשלוח, 3 ימים בשבוע"],
  ])("%s", (_, windows, line) => {
    hours(windows);
    expect(state("order-windows")).toBe(line);
  });

  it("0 windows and a whole day by arrangement", () => {
    hours([], { timeMode: "day" });
    expect(state("order-windows")).toBe("יום שלם, השעה בתיאום");
  });

  it("closed, a tap on the row opens it, and the line stays", () => {
    hours([win(0)]);
    const row = screen.getByTestId("order-windows");
    expect(row).not.toHaveAttribute("open");
    fireEvent.click(within(row).getByRole("heading", { level: 3 }));
    expect(row).toHaveAttribute("open");
    expect(state("order-windows")).toContain("יום ראשון");
  });
});

describe("«לשלוח הזמנות גם למישהו נוסף»", () => {
  const person = (n) => ({ id: `d${n}`, channel: "email", address: `a${n}@example.com`, status: "active", scope: "all" });
  it.each([
    ["0", [], "עוד לא הוספתם אף אחד"],
    ["1", [person(1)], "נוסף אדם אחד"],
    ["many", [person(1), person(2), person(3)], "נוספו 3 אנשים"],
  ])("%s", async (_, list, line) => {
    load.loadDestinations.mockResolvedValue(list);
    wrap(<OrderDestinationsCard active />);
    await waitFor(() => expect(state("destinations")).toBe(line));
  });

  it("a failed read claims nothing", async () => {
    load.loadDestinations.mockRejectedValue(new Error("x"));
    wrap(<OrderDestinationsCard active />);
    await screen.findByTestId("destinations-load-error");
    expect(state("destinations")).toBeUndefined();
  });
});
