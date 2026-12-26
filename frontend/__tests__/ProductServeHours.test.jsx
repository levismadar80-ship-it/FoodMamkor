// @ts-check
// MEH-4572 chunk D — a dish whose menu group has serving hours takes only the
// slots that start inside them (Israel clock, start included, end not), says so
// under the dish, and names itself when a cart is left with no slot.
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "@/messages/he.json";
import ProductWeekdaysLine from "@/components/public/ProductWeekdaysLine";
import { israelHhmm, limitingProduct, slotsForProducts } from "@/lib/product-weekdays";

const BREAKFAST = { start: "08:00", end: "12:00" };
// Thursday 19/11/2026, Israel = UTC+2.
const at = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  const utc = new Date(Date.UTC(2026, 10, 19, h - 2, m));
  return { start: utc.toISOString(), end: utc.toISOString(), fulfilment: "pickup", alcohol_ok: true };
};
const SLOTS = [at("07:30"), at("08:00"), at("11:30"), at("12:00"), at("15:00")];
const NOW = new Date("2026-11-18T10:00:00Z");
const dish = (id, serve_hours = null) => ({ id, name: id, available_weekdays: null, lead_days: null, serve_hours });

describe("serving hours on the slots", () => {
  it("reads the slot's hour on the Israel clock", () => {
    expect(israelHhmm(at("08:00").start)).toBe("08:00");
    expect(israelHhmm("2026-11-19T21:30:00Z")).toBe("23:30");
  });

  it("0 dishes with hours: every slot", () => {
    expect(slotsForProducts(SLOTS, [dish("a")], NOW)).toEqual(SLOTS);
  });

  it("1 dish with hours: only slots from the start up to, not including, the end", () => {
    const starts = slotsForProducts(SLOTS, [dish("a", BREAKFAST)], NOW).map((s) => israelHhmm(s.start));
    expect(starts).toEqual(["08:00", "11:30"]);
  });

  it("a parcel leaves on a day, so its slot ignores the serving hours", () => {
    const parcel = { ...at("07:30"), fulfilment: "shipping" };
    expect(slotsForProducts([parcel, at("07:30")], [dish("a", BREAKFAST)], NOW)).toEqual([parcel]);
  });

  it("many dishes with hours that never meet: no slot, and the one to name frees one", () => {
    const breakfast = dish("breakfast", BREAKFAST);
    const dinner = dish("dinner", { start: "14:00", end: "22:00" });
    expect(slotsForProducts(SLOTS, [breakfast, dinner], NOW)).toEqual([]);
    expect([breakfast, dinner]).toContain(limitingProduct(SLOTS, [breakfast, dinner], NOW));
  });
});

describe("the line under a dish", () => {
  const withIntl = (node) => <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">{node}</NextIntlClientProvider>;

  it("names the hours when there are some and nothing when there are none", () => {
    const { rerender } = render(withIntl(<ProductWeekdaysLine product={dish("a")} />));
    expect(screen.queryByTestId("product-weekdays-line")).toBeNull();
    rerender(withIntl(<ProductWeekdaysLine product={dish("a", BREAKFAST)} />));
    expect(screen.getByTestId("product-weekdays-line").textContent).toBe("מוגש בין 08:00 ל-12:00");
  });
});
