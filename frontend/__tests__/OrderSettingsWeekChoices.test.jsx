/**
 * MEH-4021 — «כמה זמן מראש» and «ביטול על ידי לקוחות» go up to a week, the
 * server's cap for both (PRODUCT_ORDER_MAX_LEAD_HOURS / _CUTOFF_HOURS = 168),
 * and the day values read in days, not «168 שעות».
 */
import { describe, it, expect, vi } from "vitest";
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
const values = (select) => [...select.querySelectorAll("option")].map((o) => Number(o.value));
const labelOf = (select, value) => select.querySelector(`option[value="${value}"]`)?.textContent;

const WEEK = [0, 1, 2, 3, 6, 12, 24, 48, 72, 96, 120, 168];

describe("MEH-4021 — lead time and cancel cutoff up to a week", () => {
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

  it("a stored value that is not a choice still shows, in place", () => {
    show({ ...SETTINGS, lead_time_hours: 36 });
    expect(values(leadSelect())).toEqual([0, 1, 2, 3, 6, 12, 24, 36, 48, 72, 96, 120, 168]);
    expect(leadSelect().value).toBe("36");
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
