/**
 * MEH-4021 — «כמה זמן מראש» and «ביטול על ידי לקוחות» go up to a week, the
 * server's cap for both (PRODUCT_ORDER_MAX_LEAD_HOURS / _CUTOFF_HOURS = 168),
 * and the day values read in days, not «168 שעות».
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));

import OrderSettingsCard from "@/components/dashboard/orders/OrderSettingsCard";
import api from "@/lib/api";

const SETTINGS = {
  enabled: true,
  auto_confirm: false,
  auto_confirm_slot_cap: null,
  cancel_cutoff_hours: 24,
  shabbat_observant: true,
  min_order_agorot: null,
  slot_minutes: 60,
  lead_time_hours: 24,
  business_id_number: "512345678",
  alcohol_licensed: false,
  producer_id: "11111111-1111-4111-8111-111111111111",
};

const show = (settings = SETTINGS, { locale = "he", messages = he } = {}) =>
  render(
    <NextIntlClientProvider locale={locale} messages={messages} timeZone="Asia/Jerusalem">
      <OrderSettingsCard settings={settings} onSaved={() => {}} />
    </NextIntlClientProvider>,
  );

const leadSelect = () => screen.getByLabelText("כמה זמן מראש לקוחות צריכים להזמין");
const cutoffSelect = () => screen.getByLabelText("ביטול על ידי לקוחות");
const values = (select) => [...select.querySelectorAll("option")].filter((o) => o.value !== "other").map((o) => Number(o.value));
const labelOf = (select, value) => select.querySelector(`option[value="${value}"]`)?.textContent;

const WEEK = [0, 1, 2, 3, 6, 12, 24, 48, 72, 96, 120, 168];

describe("MEH-4021 — lead time and cancel cutoff up to a week", () => {
  beforeEach(() => vi.clearAllMocks());

  it("both lists offer every choice up to 168 hours", () => {
    show();
    expect(values(leadSelect())).toEqual(WEEK);
    expect(values(cutoffSelect())).toEqual(WEEK);
  });

  it("the day values read in days (Hebrew)", () => {
    show();
    expect(labelOf(leadSelect(), 72)).toBe("3 ימים מראש");
    expect(labelOf(leadSelect(), 120)).toBe("5 ימים מראש");
    expect(labelOf(leadSelect(), 168)).toBe("שבוע מראש");
    expect(labelOf(cutoffSelect(), 96)).toBe("לקוחות יכולים לבטל עד 4 ימים לפני המועד");
    expect(labelOf(cutoffSelect(), 168)).toBe("לקוחות יכולים לבטל עד שבוע לפני המועד");
  });

  it("24 and 48 keep their hour labels", () => {
    show();
    expect(labelOf(leadSelect(), 48)).toBe("48 שעות מראש");
    expect(labelOf(cutoffSelect(), 24)).toBe("לקוחות יכולים לבטל עד 24 שעות לפני המועד");
  });

  it("English labels the day values in days too", () => {
    show(SETTINGS, { locale: "en", messages: en });
    const lead = screen.getByLabelText(en.dashboard.producer.orders.settings.lead_time);
    const cutoff = screen.getByLabelText(en.dashboard.producer.orders.settings.cutoff_label);
    expect(labelOf(lead, 168)).toBe("A week ahead");
    expect(labelOf(cutoff, 72)).toBe("Customers can cancel up to 3 days before the slot");
  });

  it("closed: «אחר…» is the last choice and no hours field shows", () => {
    show();
    expect(leadSelect().querySelector("option:last-child").textContent).toBe("אחר…");
    expect(cutoffSelect().querySelector("option:last-child").textContent).toBe("אחר…");
    expect(screen.queryByTestId("orders-lead-other")).toBeNull();
    expect(screen.queryByTestId("orders-cutoff-other")).toBeNull();
  });

  it("a stored value off the list opens in «אחר», with the number in the field", () => {
    show({ ...SETTINGS, lead_time_hours: 36 });
    expect(leadSelect().value).toBe("other");
    expect(screen.getByTestId("orders-lead-other").value).toBe("36");
    expect(values(leadSelect())).not.toContain(36);
  });

  it("«אחר» → 36 hours is saved; a number over 168 is held at 168", async () => {
    api.put.mockResolvedValue({ data: {} });
    show();
    fireEvent.change(leadSelect(), { target: { value: "other" } });
    fireEvent.change(screen.getByTestId("orders-lead-other"), { target: { value: "36" } });
    fireEvent.change(cutoffSelect(), { target: { value: "other" } });
    fireEvent.change(screen.getByTestId("orders-cutoff-other"), { target: { value: "500" } });
    fireEvent.blur(screen.getByTestId("orders-cutoff-other"));
    expect(screen.getByLabelText("מספר שעות (עד 168)", { selector: "[data-testid=orders-cutoff-other]" }).value).toBe("168");
    await act(async () => fireEvent.click(screen.getByTestId("orders-settings-save")));
    expect(api.put.mock.calls[0][1]).toMatchObject({ lead_time_hours: 36, cancel_cutoff_hours: 168 });
  });

  it("an emptied field is not saved as 0; leaving it puts the saved number back", async () => {
    api.put.mockResolvedValue({ data: {} });
    show({ ...SETTINGS, lead_time_hours: 36 });
    const field = screen.getByTestId("orders-lead-other");
    fireEvent.change(field, { target: { value: "" } });
    expect(field.value).toBe("");
    fireEvent.blur(field);
    expect(field.value).toBe("36");
    await act(async () => fireEvent.click(screen.getByTestId("orders-settings-save")));
    expect(api.put.mock.calls[0][1]).toMatchObject({ lead_time_hours: 36 });
  });

  it("a setup draft with an hours value off the list opens «אחר» with that number", () => {
    const { rerender } = show();
    expect(leadSelect().value).toBe("24");
    rerender(
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrderSettingsCard settings={SETTINGS} onSaved={() => {}} draft={{ lead_time_hours: 100 }} />
      </NextIntlClientProvider>,
    );
    expect(leadSelect().value).toBe("other");
    expect(screen.getByTestId("orders-lead-other").value).toBe("100");
  });

  it("picking a listed value again closes «אחר»", () => {
    show({ ...SETTINGS, lead_time_hours: 36 });
    fireEvent.change(leadSelect(), { target: { value: "48" } });
    expect(screen.queryByTestId("orders-lead-other")).toBeNull();
    expect(leadSelect().value).toBe("48");
  });

  it("picking «שבוע מראש» saves 168 hours", async () => {
    api.put.mockResolvedValue({ data: {} });
    show();
    fireEvent.change(leadSelect(), { target: { value: "168" } });
    fireEvent.change(cutoffSelect(), { target: { value: "72" } });
    await act(async () => fireEvent.click(screen.getByTestId("orders-settings-save")));
    expect(api.put.mock.calls[0][1]).toMatchObject({ lead_time_hours: 168, cancel_cutoff_hours: 72 });
  });
});
