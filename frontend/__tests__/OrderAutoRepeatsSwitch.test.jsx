/**
 * Refs MEH-4467 — «לאשר אוטומטית הזמנות קבועות» in the order settings card.
 *
 * States covered: off / on (each with its own sentence); hidden while every
 * order is approved by itself, and in whole-day mode, where the server would
 * ignore it; the choice survives being hidden and goes out in the save.
 * REUSES: __tests__/OrderSettingsSetupSteps.test.jsx (card render, settings).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const apiMock = vi.hoisted(() => ({ put: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: apiMock }));

import OrderSettingsCard from "@/components/dashboard/orders/OrderSettingsCard";

const S = he.dashboard.producer.orders.settings;
const SETTINGS = {
  producer_id: "11111111-1111-4111-8111-111111111111",
  alcohol_licensed: false,
  enabled: true,
  business_id_number: "512345678",
  auto_confirm: false,
  auto_confirm_slot_cap: null,
  auto_confirm_repeats: false,
  shabbat_observant: false,
  min_order_agorot: null,
  slot_minutes: 60,
  lead_time_hours: 24,
  cancel_cutoff_hours: 24,
};

const showCard = (extra = {}) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderSettingsCard settings={{ ...SETTINGS, ...extra }} onSaved={() => {}} />
    </NextIntlClientProvider>,
  );
const repeats = () => screen.queryByTestId("orders-auto-repeats");

beforeEach(() => {
  apiMock.put.mockReset();
  apiMock.put.mockResolvedValue({ data: SETTINGS });
});

describe("weekly orders approved by themselves", () => {
  it("is off by default, and turning it on says what still waits and is saved", async () => {
    showCard();
    expect(screen.getByText(S.state_repeats_off)).toBeTruthy();
    fireEvent.click(repeats());
    expect(screen.getByText(S.state_repeats_on)).toBeTruthy();
    // The general switch above may no longer say «every order».
    expect(screen.getByText(S.state_auto_off_repeats)).toBeTruthy();
    fireEvent.click(screen.getByTestId("orders-settings-save"));
    await screen.findByText(S.saved);
    expect(apiMock.put.mock.calls[0][1].auto_confirm_repeats).toBe(true);
  });

  it("is hidden while every order is approved by itself, and keeps the choice", async () => {
    showCard({ auto_confirm: true, auto_confirm_slot_cap: 5, auto_confirm_repeats: true });
    expect(repeats()).toBeNull();
    fireEvent.click(screen.getByTestId("orders-settings-save"));
    await screen.findByText(S.saved);
    expect(apiMock.put.mock.calls[0][1].auto_confirm_repeats).toBe(true);
  });

  it("is hidden in whole-day mode, where the hour is arranged by hand", () => {
    showCard({ time_mode: "day", auto_confirm_repeats: true });
    expect(repeats()).toBeNull();
  });
});
