// MEH-4467: an event stands on its own day for a visitor in any zone.
// vitest workers cannot change TZ, so each zone gets a small node process.
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { itemsByDay } from "@/lib/items-by-day";

const MODULE = resolve(__dirname, "../lib/items-by-day.js");
const PROBE = `
  import { itemsByDay } from ${JSON.stringify(`file://${MODULE}`)};
  console.log([...itemsByDay([{ event_date: "2027-01-05" }]).keys()].join());
`;

describe("itemsByDay", () => {
  it.each(["America/New_York", "UTC", "Asia/Jerusalem", "Pacific/Auckland"])("the 5th is the 5th in %s", (TZ) => {
    const out = execFileSync(process.execPath, ["--input-type=module", "-e", PROBE], { env: { ...process.env, TZ } });
    expect(String(out).trim()).toBe("2027-01-05");
  });

  it("groups one day's items together, and leaves out what has no real day", () => {
    const [a, b, c] = [{ id: 1, event_date: "2027-01-05" }, { id: 2, event_date: "2027-01-05" }, { id: 3, event_date: "2027-01-06" }];
    const none = [{ event_date: null }, { event_date: "soon" }, { event_date: "2027-01-05", by_arrangement: true }];
    expect([...itemsByDay([a, b, c, ...none])]).toEqual([["2027-01-05", [a, b]], ["2027-01-06", [c]]]);
    expect(itemsByDay([]).size).toBe(0);
  });
});
