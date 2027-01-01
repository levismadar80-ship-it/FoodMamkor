/**
 * Refs MEH-4821: the map line reads the shop's typed hours as the assistant
 * does. tests/fixtures/store_hours_cases.json is read by tests/test_store_hours.py
 * too, so a text only one side can read fails here or there.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DAY_KEYS } from "@/lib/hours";
import { storeOpenStatus } from "@/lib/store-open-status";

// A fixture, not source text: the same cases the backend test reads.
const { cases } = JSON.parse(readFileSync(resolve(__dirname, "../../tests/fixtures/store_hours_cases.json"), "utf8"));

describe("the shop's typed hours on the map", () => {
  it.each(cases)("$name", ({ text, day, time, state, next }) => {
    const now = new Date(`${new Date(Date.UTC(2026, 11, 27 + day)).toISOString().slice(0, 10)}T${time}:00+02:00`);
    const told = storeOpenStatus({ has_physical_location: true, opening_hours: text }, now);
    expect(told === null ? "unknown" : told.kind.replace("closing_soon", "open")).toBe(state);
    if (!next) return;
    const [ahead, at] = next;
    const when = ahead === 0 ? { when: "today" } : ahead === 1 ? { when: "tomorrow" } : { when: "day", dayKey: DAY_KEYS[(day + ahead) % 7] };
    expect(told).toEqual({ kind: "closed", time: at, ...when });
  });
});
