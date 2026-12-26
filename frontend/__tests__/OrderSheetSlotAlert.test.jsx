// MEH-3216 follow-up (Sapir 15/12) — «לעדכן אותי במייל אם יתפנה» under a full
// time, and a day-only business whose day is full (before, the day vanished).
// Cells: signed out → login; signed in → PUT, waiting line, cancel → DELETE;
// already waiting (read from /mine) → waiting line at once; owner preview →
// no button; day-only full day → muted «מלא» day, other days offered.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";

const auth = vi.hoisted(() => ({ user: null }));
vi.mock("@/i18n/navigation", async () => ({ Link: (await import("next/link")).default, useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn(), get: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
vi.mock("@/lib/auth-context", () => ({ useOptionalAuth: () => auth }));

import api from "@/lib/api";
import OrderSheet from "@/components/public/OrderSheet";
import { consumePendingAction, SLOT_ALERT_INTENT } from "@/lib/pending-action";
import { PreviewModeProvider } from "@/lib/preview-mode";

const PRODUCER = "7e57a6f0-0000-4000-8000-000000000007";
const BREAD = "0a000000-0000-4000-8000-00000000000a";
const S = he.producer.detail.order_sheet;
const product = { id: BREAD, name: "חלה", image_url: null, price_min_agorot: 2800, price_max_agorot: 2800, price_unit: "unit", price_is_estimate: false, in_stock: true, contains_alcohol: false };
const slot = (start, hours = 1) => ({ start, end: new Date(Date.parse(start) + hours * 3600e3).toISOString(), fulfilment: "pickup", alcohol_ok: true });
const D1_08 = "2026-11-20T08:00:00Z";
const D1_10 = "2026-11-20T10:00:00Z";
const D2_08 = "2026-11-22T08:00:00Z";
const D3_08 = "2026-11-23T08:00:00Z";

const menu = (open, full, extra = {}) => ({
  producer_id: PRODUCER, min_order_agorot: null, cancel_cutoff_hours: 12, lead_time_hours: 0,
  business_id_number: "512345678", products: [product], pickup_points: [],
  slots: open, full_slots: full, ...extra,
});
const radios = (testId) => within(screen.getByTestId(testId)).getAllByRole("radio");
const byValue = (testId, value) => radios(testId).find((radio) => radio.dataset.value === value);

function renderSheet(m, props = {}) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderSheet producer={{ id: PRODUCER }} menu={m} picks={{ [BREAD]: 1 }} onClose={() => {}} {...props} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  auth.user = null;
  api.get.mockResolvedValue({ data: { alerts: [] } });
  api.put.mockResolvedValue({ status: 204 });
  api.delete.mockResolvedValue({ status: 204 });
});

describe("«לעדכן אותי במייל אם יתפנה»", () => {
  it("signed out: the button sends her to login and back, nothing is saved", () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign, pathname: "/he/producer/x", search: "", hash: "" });
    renderSheet(menu([slot(D1_08)], [slot(D1_10)]));
    fireEvent.click(byValue("order-sheet-slot", D1_10));
    fireEvent.click(screen.getByTestId("order-sheet-slot-alert"));
    expect(assign).toHaveBeenCalledTimes(1);
    expect(String(assign.mock.calls[0][0])).toContain("login");
    expect(api.put).not.toHaveBeenCalled();
    expect(api.get).not.toHaveBeenCalled();
    // MEH-4467: the ask is kept for after the sign-in (PendingAlerts).
    expect(consumePendingAction(SLOT_ALERT_INTENT, PRODUCER)?.data).toMatchObject({ start: D1_10, fulfilment: "pickup" });
    vi.unstubAllGlobals();
  });

  it("signed in with an unverified address: says to verify, not to try again", async () => {
    auth.user = { id: "u1" };
    api.put.mockRejectedValue({ response: { status: 403, data: { detail: { code: "email_unverified" } } } });
    renderSheet(menu([slot(D1_08)], [slot(D1_10)]));
    fireEvent.click(byValue("order-sheet-slot", D1_10));
    await waitFor(() => expect(screen.getByTestId("order-sheet-slot-alert")).toBeEnabled());
    fireEvent.click(screen.getByTestId("order-sheet-slot-alert"));
    expect(await screen.findByText(he.restock.needs_verified, { exact: false })).toBeInTheDocument();
  });

  it("signed in: asks with the slot's start, kind and place; then waits; cancel deletes the same slot", async () => {
    auth.user = { id: "u1" };
    // One pickup point: the menu gives every time, open or full, its id.
    const point = "11111111-1111-4111-8111-111111111111";
    renderSheet(menu([{ ...slot(D1_08), location_id: point }], [{ ...slot(D1_10), location_id: point }]));
    fireEvent.click(byValue("order-sheet-slot", D1_10));
    // The button waits for /mine, so a tap cannot race its answer.
    expect(screen.getByTestId("order-sheet-slot-alert").disabled).toBe(true);
    await waitFor(() => expect(screen.getByTestId("order-sheet-slot-alert")).toBeEnabled());
    fireEvent.click(screen.getByTestId("order-sheet-slot-alert"));
    const asked = { start: D1_10, fulfilment: "pickup", location_id: "11111111-1111-4111-8111-111111111111" };
    expect(api.put).toHaveBeenCalledWith(`/producers/${PRODUCER}/slot-alert`, asked);
    expect((await screen.findByTestId("order-sheet-slot-alert-waiting")).textContent).toBe(S.slot_alert_waiting);
    fireEvent.click(screen.getByTestId("order-sheet-slot-alert-cancel"));
    expect(api.delete).toHaveBeenCalledWith(`/producers/${PRODUCER}/slot-alert`, { params: asked });
    await waitFor(() => expect(screen.getByTestId("order-sheet-slot-alert").textContent).toBe(S.slot_alert_ask));
  });

  it("already waiting (from /mine, another instant notation): shows the waiting line", async () => {
    auth.user = { id: "u-waiting" }; // its own reader key: no read cached by an earlier test
    api.get.mockResolvedValue({ data: { alerts: [{ start: "2026-11-20T10:00:00+00:00", fulfilment: "pickup", location_id: null, zone_name: null }] } });
    renderSheet(menu([slot(D1_08)], [slot(D1_10)]));
    fireEvent.click(byValue("order-sheet-slot", D1_10));
    expect(await screen.findByTestId("order-sheet-slot-alert-waiting")).toBeTruthy();
    expect(api.get).toHaveBeenCalledWith(`/producers/${PRODUCER}/slot-alerts/mine`);
  });

  it("the owner's preview of her own sheet offers no button", () => {
    const mode = { ownerOrderMenu: true };
    auth.user = { id: "u1" };
    render(
      <PreviewModeProvider {...mode}>
        <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
          <OrderSheet producer={{ id: PRODUCER }} menu={menu([slot(D1_08)], [slot(D1_10)])} picks={{ [BREAD]: 1 }} onClose={() => {}} />
        </NextIntlClientProvider>
      </PreviewModeProvider>,
    );
    fireEvent.click(byValue("order-sheet-slot", D1_10));
    expect(screen.getByTestId("order-sheet-full")).toBeTruthy();
    expect(screen.queryByTestId("order-sheet-slot-alert")).toBeNull();
  });
});

describe("a day-only business with a full day", () => {
  const dayMenu = (open, full) => menu(open.map((s) => slot(s, 10)), full.map((s) => slot(s, 10)), { time_mode: "day" });

  it("keeps the full day in the row, marked «מלא», and offers the nearest open days", () => {
    renderSheet(dayMenu([D2_08, D3_08], [D1_08]));
    const day = radios("order-sheet-day")[0];
    expect(day.textContent).toContain("מלא");
    expect(day.className).toContain("border-dashed");
    fireEvent.click(day);
    const block = screen.getByTestId("order-sheet-full");
    expect(block.textContent).toContain(S.full_day_other_days);
    // No «the hour is agreed later» line under a day that cannot be ordered.
    expect(screen.queryByTestId("order-sheet-day-only-hint")).toBeNull();
    expect(radios("order-sheet-full-nearest").map((b) => b.getAttribute("data-value"))).toEqual([D2_08, D3_08]);
    fireEvent.click(byValue("order-sheet-full-nearest", D2_08));
    expect(screen.queryByTestId("order-sheet-full")).toBeNull();
  });

  it("no other day open: says the day is full and points to the business", () => {
    renderSheet(dayMenu([], [D1_08, D2_08]));
    // Every day full: the all-full line, not «no times at all».
    expect(screen.getByTestId("order-sheet-no-slots").textContent).toBe(S.all_full);
  });
});
