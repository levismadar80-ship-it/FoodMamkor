/**
 * MEH-4166: the browser and the server give the same next date.
 *
 * tests/fixtures/next_handover_cases.json is read by tests/test_next_handover.py
 * too. Every `plain` case (no festival or vacation) must come out
 * of the browser's own computation with the server's first date; the others
 * are the server's alone, and the browser takes them from `upcoming`.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { awayOf, nextDeliveryDate, cutoffOfRow, upcomingOfRows } from "@/lib/next-delivery";
import { ProducerDetailSchema } from "@/lib/schemas";

// A fixture, not source text: the same cases the backend test reads.
const { cases } = JSON.parse(readFileSync(resolve(__dirname, "../../tests/fixtures/next_handover_cases.json"), "utf8"));

describe("plain cases: the browser's own date is the server's", () => {
  const plain = cases.filter((c) => c.plain);
  it("the fixture has plain cases", () => {
    expect(plain.length).toBeGreaterThan(10);
  });
  it.each(plain.map((c) => [c.name, c]))("%s", (_name, c) => {
    const cutoff = c.cutoff ? cutoffOfRow({ order_cutoff_day: c.cutoff[0], order_cutoff_time: c.cutoff[1] }) : null;
    const next = nextDeliveryDate({ days: c.days, orderWindow: c.window || null, cutoff, now: new Date(c.now), closedOn: c.closed?.dates, opensOn: c.closed?.opens });
    expect(next ? next.date : null).toBe(c.first);
  });
});

describe("the server's dates win", () => {
  const upcoming = [
    { date: "2026-09-28", open_until: "2026-09-27T21:00:00Z" },
    { date: "2026-10-05", open_until: "2026-10-04T21:00:00Z" },
  ];

  it("a festival the browser does not know is skipped (Yom Kippur, Mon 21/9)", () => {
    const now = new Date("2026-09-20T07:00:00Z");
    expect(nextDeliveryDate({ days: ["שני"], now }).date).toBe("2026-09-21");
    expect(nextDeliveryDate({ days: ["שני"], now, upcoming })).toEqual({ date: "2026-09-28", dayIndex: 1 });
  });

  it("a cached page drops a date whose cutoff has passed", () => {
    const now = new Date("2026-09-27T21:00:00Z");
    expect(nextDeliveryDate({ days: ["שני"], now, upcoming }).date).toBe("2026-10-05");
  });

  it("an empty list means no date, even with days", () => {
    expect(nextDeliveryDate({ days: ["שני"], now: new Date("2026-09-20T07:00:00Z"), upcoming: [] })).toBeNull();
  });

  it("dates after a vacation are shown, though the business is on vacation now", () => {
    const now = new Date("2026-09-20T07:00:00Z");
    expect(nextDeliveryDate({ days: ["שני"], now, onVacation: true })).toBeNull();
    expect(nextDeliveryDate({ days: ["שני"], now, onVacation: true, upcoming }).date).toBe("2026-09-28");
  });
});

describe("upcomingOfRows: a group follows its first row only when their cutoffs agree", () => {
  const up = [{ date: "2026-12-03", open_until: "2026-11-30T10:00:00Z" }];
  const cut = { order_cutoff_day: "שני", order_cutoff_time: "12:00" };

  it("no row states a cutoff: the first row's dates", () => {
    expect(upcomingOfRows([{ upcoming: up }, {}])).toBe(up);
  });
  it("all rows share the first row's cutoff: its dates", () => {
    expect(upcomingOfRows([{ upcoming: up, ...cut }, { ...cut }])).toBe(up);
  });
  it("the first row's cutoff is not shared: computed here instead", () => {
    expect(upcomingOfRows([{ upcoming: up, ...cut }, {}])).toBeUndefined();
  });
  it("a payload without dates: computed here", () => {
    expect(upcomingOfRows([{}])).toBeUndefined();
  });
});

describe("the business page parse keeps the dates", () => {
  it("on a pickup point and a delivery area", () => {
    const up = [{ date: "2026-12-03", open_until: "2026-11-30T10:00:00Z" }];
    const parsed = ProducerDetailSchema.loose().parse({
      id: "00000000-0000-4000-8000-000000000001",
      name: "x",
      locations: [{ kind: "pickup", upcoming: up }],
      delivery_areas: [{ city: "חדרה", upcoming: up }],
    });
    expect(parsed.locations[0].upcoming).toEqual(up);
    expect(parsed.delivery_areas[0].upcoming).toEqual(up);
  });
});

describe("awayOf: what the payload says about dates with no hand-over", () => {
  const now = new Date("2026-11-24T07:00:00Z");
  it("a closed date counts, also where the shop keeps its usual hours; another day's own hours do not", () => {
    const special_hours = {
      "2026-12-01": { ranges: [] },
      "2026-12-08": { ranges: [], as_usual: true },
      "2026-12-15": { ranges: [{ open: "09:00", close: "12:00" }] },
    };
    expect(awayOf({ special_hours, opening_date: "2026-11-30" }, now)).toEqual({ closedOn: ["2026-12-01", "2026-12-08"], opensOn: "2026-11-30" });
  });
  it("no business, or one with neither: nothing", () => {
    expect(awayOf(null, now)).toEqual({ closedOn: [], opensOn: null });
  });
});
