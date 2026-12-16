/**
 * MEH-4467 screen 7 — no bare switch on the order settings: each of the three
 * switches (orders on site, auto-confirm, custom requests) carries one line
 * under its label saying what its position means now, and the line follows
 * the switch. The switch names that line as its description.
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));

import OrderSettingsCard from "@/components/dashboard/orders/OrderSettingsCard";

const S = he.dashboard.producer.orders.settings;
const SETTINGS = {
  enabled: false,
  auto_confirm: false,
  auto_confirm_slot_cap: null,
  cancel_cutoff_hours: 24,
  shabbat_observant: true,
  min_order_agorot: null,
  slot_minutes: 60,
  lead_time_hours: 24,
  business_id_number: "512345678",
  alcohol_licensed: false,
  custom_requests: false,
  producer_id: "11111111-1111-4111-8111-111111111111",
};

const show = (settings) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderSettingsCard settings={settings} onSaved={() => {}} />
    </NextIntlClientProvider>,
  );

const CASES = [
  ["orders-enabled", "state_enabled_off", "state_enabled_on"],
  // Tapping auto-confirm on fills the default cap (3), so the line names it.
  ["orders-auto", "state_auto_off", "state_auto_on", { count: "3" }],
  ["orders-custom", "state_custom_off", "state_custom_on"],
];

describe("order settings switches say what they mean (MEH-4467)", () => {
  it.each(CASES)("%s: the line reads «כבוי…» off, «פעיל…» after a tap, and describes the switch", (id, off, on, vars) => {
    show(SETTINGS);
    const sw = screen.getByTestId(id);
    const line = screen.getByTestId(`${id}-state`);
    expect(line).toHaveTextContent(S[off]);
    expect(sw.getAttribute("aria-describedby")).toBe(line.id);
    fireEvent.click(sw);
    const want = Object.entries(vars ?? {}).reduce((text, [k, v]) => text.replace(`{${k}}`, v), S[on]);
    expect(screen.getByTestId(`${id}-state`)).toHaveTextContent(want);
  });

  it("auto-confirm with the cap emptied says every order confirms itself", () => {
    show({ ...SETTINGS, auto_confirm: true, auto_confirm_slot_cap: null });
    expect(screen.getByTestId("orders-auto-state")).toHaveTextContent(S.state_auto_on_any);
  });

  it("only «לקבל הזמנות באתר» off is amber: it is the one that stops orders", () => {
    show(SETTINGS);
    expect(screen.getByTestId("orders-enabled-state").className).toContain("text-warning-700");
    expect(screen.getByTestId("orders-auto-state").className).not.toContain("text-warning-700");
    fireEvent.click(screen.getByTestId("orders-enabled"));
    expect(screen.getByTestId("orders-enabled-state").className).not.toContain("text-warning-700");
  });
});
