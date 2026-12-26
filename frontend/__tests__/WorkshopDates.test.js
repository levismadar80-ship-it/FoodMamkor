/**
 * The date shortcuts of /experiences see every coming date of a recurring
 * workshop, not only its first. The assistants' search answers the same cases
 * (tests/test_meh2109_workshop_dates.py).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { rowsWhen } from "@/lib/event-date-filter";

const { cases } = JSON.parse(readFileSync(resolve(__dirname, "../../tests/fixtures/workshop_dates_cases.json"), "utf8"));
const TODAY = "2026-03-02";
const day = (offset) => new Date(Date.parse(`${TODAY}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
const rowOf = (c) => ({
  id: c.name,
  event_date: day(c.first),
  event_time: "10:00",
  by_arrangement: c.by_arrangement,
  sessions: c.sessions.map((offset) => ({ date: day(offset), time: "18:00" })),
});

describe("date shortcuts and a workshop's dates", () => {
  it.each(cases.map((c) => [c.name, c]))("%s", (_name, c) => {
    const found = rowsWhen([rowOf(c)], c.ask, TODAY);
    expect(found.map((row) => row.event_date)).toEqual(c.on === null ? [] : [day(c.on)]);
  });

  it("orders by the matched date and time, and shows that time", () => {
    const weekly = { id: "w", event_date: day(-14), event_time: "08:00", sessions: [{ date: day(0), time: "18:00" }] };
    const oneOff = { id: "o", event_date: day(0), event_time: "09:00", sessions: [] };
    expect(rowsWhen([weekly, oneOff], "today", TODAY).map((row) => [row.id, row.event_time])).toEqual([["o", "09:00"], ["w", "18:00"]]);
  });

  it("leaves the rows alone with no shortcut when their dates stand", () => {
    const rows = [{ id: "a", event_date: day(1) }, { id: "past-no-next", event_date: day(-14) }];
    expect(rowsWhen(rows, null, TODAY)).toBe(rows);
  });

  it("shows and orders by the next coming date with no shortcut", () => {
    const weekly = { id: "w", event_date: day(-14), event_time: "08:00", sessions: [{ date: day(5), time: "18:00" }] };
    const oneOff = { id: "o", event_date: day(2), event_time: "09:00" };
    const arranged = { id: "r", event_date: day(0), by_arrangement: true };
    const found = rowsWhen([weekly, oneOff, arranged], null, TODAY);
    expect(found.map((row) => [row.id, row.event_date])).toEqual([["o", day(2)], ["w", day(5)], ["r", day(0)]]);
  });
});
