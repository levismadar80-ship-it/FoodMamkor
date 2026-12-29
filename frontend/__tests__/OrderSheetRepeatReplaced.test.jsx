/**
 * MEH-4467 — the order that replaces a weekly one opens with «להזמין את זה
 * שוב כל שבוע» ticked. The matrix: marked / not marked / marked for another
 * business / signed out / an order the owner adds · taken back by hand · sign-out.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";

const { manual, auth } = vi.hoisted(() => ({ manual: { on: false }, auth: { user: null } }));
vi.mock("@/i18n/navigation", async () => ({ useRouter: () => ({ push: vi.fn() }), Link: (await import("./helpers/plain-link")).PlainLink }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn(() => new Promise(() => {})) } }));
vi.mock("@/lib/preview-mode", async (load) => ({ ...(await load()), useManualOrder: () => manual.on }));
vi.mock("@/lib/auth-context", async (load) => ({ ...(await load()), useOptionalAuth: () => auth }));

import OrderSheet, { forgetOrderDrafts } from "@/components/public/OrderSheet";
import { forgetRepeat, noteRepeat, opensRepeating } from "@/lib/repeat-mark";
import { stashOrderAgain, takeOrderAgain } from "@/lib/order-again";
import { runSignOutCleanups } from "@/lib/sign-out-cleanup";

const BREAD = "0a000000-0000-4000-8000-00000000000a";
const product = { id: BREAD, name: "חלה", image_url: null, price_min_agorot: 2800, price_max_agorot: 2800, price_unit: "unit", price_is_estimate: false, in_stock: true, contains_alcohol: false };
const slot = { start: "2026-11-20T08:00:00Z", end: "2026-11-20T08:00:00Z", fulfilment: "pickup", alcohol_ok: true, location_id: null, zone_name: null };
const menu = { producer_id: "a", min_order_agorot: null, cancel_cutoff_hours: 12, lead_time_hours: 0, business_id_number: "512345678", products: [product], pickup_points: [], slots: [slot] };

const open = (over = {}) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderSheet producer={{ id: "a", locations: [], delivery_areas: [] }} menu={{ ...menu, ...over }} picks={{ [BREAD]: 1 }} onClose={() => {}} />
    </NextIntlClientProvider>,
  );
const box = () => screen.getByRole("checkbox", { name: he.order_repeat.sheet_label });

beforeEach(() => {
  forgetOrderDrafts();
  forgetRepeat();
  manual.on = false;
  auth.user = { id: "u1", name: "דנה" };
});

describe("the order that replaces a weekly one", () => {
  it("opens ticked, and says what the tick does", () => {
    noteRepeat("a");
    open();
    expect(box()).toBeChecked();
    expect(screen.getByTestId("order-sheet-repeat-hint")).toBeInTheDocument();
  });

  it.each([["nothing marked", null], ["another business marked", "b"]])("%s: not ticked", (_, id) => {
    if (id) noteRepeat(id);
    open();
    expect(box()).not.toBeChecked();
  });

  it("unticked by hand: the sheet opened again stays unticked", () => {
    noteRepeat("a");
    const { unmount } = open();
    fireEvent.click(box());
    unmount();
    open();
    expect(box()).not.toBeChecked();
  });

  it("closed and opened again: still ticked", () => {
    noteRepeat("a");
    open().unmount();
    open();
    expect(box()).toBeChecked();
  });

  it("signed out: no box to tick", () => {
    noteRepeat("a");
    auth.user = null;
    open();
    expect(screen.queryByRole("checkbox", { name: he.order_repeat.sheet_label })).toBeNull();
  });

  // MEH-4467: next week's order would always be made too late; the server refuses it.
  it.each([[168, false], [144, true]])("the business asks for %i hours' notice: a box to tick is %s", (hours, shown) => {
    open({ lead_time_hours: hours });
    expect(screen.queryByRole("checkbox", { name: he.order_repeat.sheet_label }) !== null).toBe(shown);
  });

  it("an order the owner adds: not a weekly one", () => {
    manual.on = true;
    noteRepeat("a");
    open();
    expect(screen.queryByRole("checkbox", { name: he.order_repeat.sheet_label, checked: true })).toBeNull();
  });

  it("sign-out forgets it, also before a sheet was opened", () => {
    noteRepeat("a");
    runSignOutCleanups();
    expect(opensRepeating("a")).toBe(false);
  });

  it("another cart brought from an order that replaces nothing forgets it", () => {
    noteRepeat("a");
    stashOrderAgain("a", [{ product_id: BREAD, qty: 1, name: "חלה" }]);
    takeOrderAgain("a");
    expect(opensRepeating("a")).toBe(false);
  });
});
