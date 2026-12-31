/**
 * MEH-4467 screen 7 — no bare switch on the order settings: each of the three
 * switches (orders on site, auto-confirm, custom requests) carries one line
 * under its label saying what its position means now, and the line follows
 * the switch. The switch names that line as its description.
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { press } from "./helpers/press-by-name";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));

import OrderSettingsCard from "@/components/dashboard/orders/OrderSettingsCard";
import { heFmt } from "./helpers/he-format";

const S = he.dashboard.producer.orders.settings;
const SETTINGS = {
  enabled: false,
  auto_confirm: false,
  auto_confirm_slot_cap: null,
  cancel_cutoff_hours: 24,
  shabbat_observant: false,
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
  ["orders-shabbat", "state_shabbat_off", "state_shabbat_on"],
  ["orders-custom", "state_custom_off", "state_custom_on"],
];

describe("order settings switches say what they mean (MEH-4467)", () => {
  it.each(CASES)("%s: the line reads «כבוי…» off, «פעיל…» after a tap, and describes the switch", (id, off, on, vars) => {
    show(SETTINGS);
    const sw = screen.getByTestId(id);
    const line = screen.getByTestId(`${id}-state`);
    expect(line).toHaveTextContent(S[off]);
    expect(sw.getAttribute("aria-describedby")).toBe(line.id);
    press(sw);
    const want = heFmt(S[on], vars ?? {});
    expect(screen.getByTestId(`${id}-state`)).toHaveTextContent(want);
  });

  it("only «לקבל הזמנות באתר» off is amber: it is the one that stops orders", () => {
    show(SETTINGS);
    expect(screen.getByTestId("orders-enabled-state").className).toContain("text-warning-700");
    expect(screen.getByTestId("orders-custom-state").className).not.toContain("text-warning-700");
    fireEvent.click(screen.getByTestId("orders-enabled"));
    expect(screen.getByTestId("orders-enabled-state").className).not.toContain("text-warning-700");
  });
});

// MEH-4467 (bug 16): «נשמר» is said about the saved form only; the next edit
// hides it, and putting the saved value back shows it again.
describe("order settings: «נשמר» after a save", () => {
  it("goes away with the next edit", async () => {
    const api = (await import("@/lib/api")).default;
    api.put.mockImplementation(async (_url, body) => ({ data: { ...SETTINGS, ...body } }));
    show({ ...SETTINGS, enabled: true });
    fireEvent.click(screen.getByTestId("orders-settings-save"));
    expect(await screen.findByText(S.saved)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("orders-custom"));
    expect(screen.queryByText(S.saved)).toBeNull();
    fireEvent.click(screen.getByTestId("orders-custom"));
    expect(screen.getByText(S.saved)).toBeInTheDocument();
  });
});
