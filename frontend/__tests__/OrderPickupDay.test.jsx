/**
 * MEH-4773 — «הגעתי» and «אאחר קצת» on the buyer's order page: only for a
 * pickup taken on, only on its day (Israel clock, to the end of the day), and
 * only when the business answers on WhatsApp. Real he.json, a frozen clock.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { SWRConfig } from "swr";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
// eslint-disable-next-line design-system/no-html-anchor -- a test double, not a control on the site
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children }) => <a href={href}>{children}</a> }));

import api from "@/lib/api";
import { GetProducerProducersProducerIdGetResponse } from "@/lib/generated/api.zod";
import OrderPickupDay, { isPickupToday } from "@/app/[locale]/order/[id]/OrderPickupDay";
import { contractRow, uuidFor } from "./helpers/contract-row";

const ID = uuidFor("bakery");
const NOW = new Date("2026-12-22T10:00:00Z"); // 12:00 in Israel
const T = he.order_status.pickup_day;
const business = (over = {}) =>
  contractRow(GetProducerProducersProducerIdGetResponse, {
    id: ID, name: "המאפייה של רותי", primary_contact_method: "whatsapp", phone: "0501234567", ...over,
  });
const order = (over = {}) => ({
  producer_id: ID, status: "confirmed", fulfilment: "pickup", customer_name: "דנה",
  slot_start: "2026-12-22T14:00:00Z", slot_end: "2026-12-22T15:00:00Z", ...over,
});

async function show(over = {}, producer = {}) {
  vi.mocked(api.get).mockResolvedValue({ data: business(producer) });
  render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <OrderPickupDay order={order(over)} />
      </NextIntlClientProvider>
    </SWRConfig>,
  );
  await waitFor(() => expect(api.get).toHaveBeenCalled());
  await act(async () => { await vi.mocked(api.get).mock.results.at(-1)?.value; });
}
const textOf = (key) => new URL(screen.getByTestId(`order-pickup-${key}`).getAttribute("href")).searchParams.get("text");

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  vi.mocked(api.get).mockClear();
});
afterEach(() => vi.useRealTimers());

describe("isPickupToday", () => {
  it.each([
    ["today, before the window", {}, true],
    ["ready", { status: "ready" }, true],
    ["today, after the window", { slot_start: "2026-12-22T06:00:00Z", slot_end: "2026-12-22T07:00:00Z" }, true],
    ["tomorrow", { slot_start: "2026-12-23T06:00:00Z", slot_end: "2026-12-23T07:00:00Z" }, false],
    ["yesterday", { slot_start: "2026-12-21T14:00:00Z", slot_end: "2026-12-21T15:00:00Z" }, false],
    ["00:30 tonight in Israel is tomorrow, not the UTC today", { slot_start: "2026-12-22T22:30:00Z" }, false],
    ["a delivery", { fulfilment: "delivery" }, false],
    ["not answered yet", { status: "pending" }, false],
    ["handed", { status: "handed" }, false],
  ])("%s", (_name, over, expected) => {
    expect(isPickupToday(order(over), NOW)).toBe(expected);
  });
});

describe("OrderPickupDay", () => {
  it("two links, each with its own message to the business's number", async () => {
    await show();
    expect(screen.getByTestId("order-pickup-here").textContent).toBe(T.here);
    expect(screen.getByTestId("order-pickup-late").textContent).toBe(T.late);
    expect(screen.getByTestId("order-pickup-here").getAttribute("href")).toContain("972501234567");
    expect(textOf("here")).toBe("היי, כאן דנה. הגעתי לאסוף את ההזמנה שלי מאתר מהמקור.");
    expect(textOf("late")).toContain("אאחר קצת לאיסוף");
    expect(screen.getByTestId("order-pickup-day").textContent).toContain("המאפייה של רותי");
  });

  it("nothing once she wrote that she can't come", async () => {
    await show({ cant_come: true });
    expect(screen.queryByTestId("order-pickup-day")).toBeNull();
  });

  it("nothing on another day", async () => {
    await show({ slot_start: "2026-12-23T06:00:00Z", slot_end: "2026-12-23T07:00:00Z" });
    expect(screen.queryByTestId("order-pickup-day")).toBeNull();
  });

  it("nothing when the business does not take WhatsApp", async () => {
    await show({}, { primary_contact_method: "phone" });
    expect(screen.queryByTestId("order-pickup-day")).toBeNull();
  });
});
