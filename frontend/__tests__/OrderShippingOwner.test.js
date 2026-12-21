// MEH-4293 — a parcel on the owner's side: no «לא הגיעו», grouped with the
// deliveries on the day sheet, and its own WhatsApp reminder words.
import { describe, expect, it } from "vitest";

import he from "@/messages/he.json";
import { buttonsFor } from "@/components/dashboard/orders/OrderActions";
import { groupDay } from "@/lib/order-day";
import { reminderText } from "@/lib/order-reminder";

const START = "2026-12-21T06:00:00Z"; // Monday, 08:00 Israel
const END = "2026-12-21T18:00:00Z";
const order = (fulfilment, over = {}) => ({
  id: fulfilment, status: "confirmed", fulfilment, slot_start: START, slot_end: END,
  time_coordinated: false, customer_name: "דנה", delivery_city: "אילת", delivery_address: "הדקל 4", ...over,
});
const LATER = new Date("2026-12-30T12:00:00Z");
const keys = (o) => buttonsFor(o, LATER).map((b) => b.key);

describe("buttonsFor a parcel", () => {
  it("never offers «לא הגיעו», while a pickup past its hour does", () => {
    expect(keys(order("pickup"))).toContain("no_show");
    expect(keys(order("shipping"))).not.toContain("no_show");
    expect(keys(order("shipping"))).not.toContain("ready");
    expect(keys(order("shipping"))).toContain("handed");
  });
});

describe("groupDay with a parcel", () => {
  it("puts it with the deliveries, not the pickups", () => {
    const day = groupDay([order("pickup"), order("shipping"), order("delivery")], "2026-12-21");
    expect(day.count).toBe(3);
    expect(day.pickups.flatMap((g) => g.orders).map((o) => o.id)).toEqual(["pickup"]);
    expect(day.deliveries.flatMap((g) => g.orders).map((o) => o.id).sort()).toEqual(["delivery", "shipping"]);
  });
});

describe("reminderText for a parcel", () => {
  const words = he.dashboard.producer.orders.day.reminder;
  const t = (key) => words[key];
  it("uses the parcel words, not the pickup or delivery ones", () => {
    expect(reminderText(order("shipping"), { today: "2026-12-20", locale: "he", t })).toBe(words.shipping);
    expect(reminderText(order("delivery"), { today: "2026-12-20", locale: "he", t })).toBe(words.delivery);
  });
});
