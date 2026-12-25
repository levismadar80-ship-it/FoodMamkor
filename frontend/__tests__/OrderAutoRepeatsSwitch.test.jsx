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
const radio = (id) => document.getElementById(`orders-approval-${id}`);
const saved = async () => {
  fireEvent.click(screen.getByTestId("orders-settings-save"));
  await screen.findByText(S.saved);
  return apiMock.put.mock.calls[0][1];
};

beforeEach(() => {
  apiMock.put.mockReset();
  apiMock.put.mockResolvedValue({ data: SETTINGS });
});

describe("«מי מאשר הזמנות?» — one question, three answers (MEH-4467)", () => {
  it.each([
    ["hand", {}],
    ["repeats", { auto_confirm_repeats: true }],
    ["all", { auto_confirm: true, auto_confirm_slot_cap: 5 }],
    // Both stored on: every order is approved by itself, weekly ones included.
    ["all", { auto_confirm: true, auto_confirm_slot_cap: 5, auto_confirm_repeats: true }],
  ])("shows «%s» for what is stored, and only it", (id, stored) => {
    showCard(stored);
    expect(["hand", "repeats", "all"].filter((one) => radio(one).checked)).toEqual([id]);
  });

  it("weekly orders only: saved without automatic approval of the rest", async () => {
    showCard();
    fireEvent.click(radio("repeats"));
    expect(await saved()).toMatchObject({ auto_confirm: false, auto_confirm_repeats: true, auto_confirm_slot_cap: null });
  });

  it("every order: saved with the cap that is on screen", async () => {
    showCard();
    fireEvent.click(radio("all"));
    expect(await saved()).toMatchObject({ auto_confirm: true, auto_confirm_slot_cap: 3 });
  });

  it("back to by hand turns both off", async () => {
    showCard({ auto_confirm: true, auto_confirm_slot_cap: 5, auto_confirm_repeats: true });
    fireEvent.click(radio("hand"));
    expect(await saved()).toMatchObject({ auto_confirm: false, auto_confirm_repeats: false, auto_confirm_slot_cap: 5 });
  });

  it("whole-day mode: no choice, a sentence says why, and what is stored is kept", async () => {
    showCard({ time_mode: "day", auto_confirm_repeats: true });
    expect(radio("hand")).toBeNull();
    expect(screen.getByTestId("orders-approval-day")).toHaveTextContent(S.approval_day);
    expect(await saved()).toMatchObject({ auto_confirm_repeats: true });
  });
});
