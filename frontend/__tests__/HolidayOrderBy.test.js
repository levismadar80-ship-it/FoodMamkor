/**
 * MEH-4870: the «הזמנה עד» line of a holiday page card. The words come from the
 * real messages, so a changed string or a broken date shows here.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createTranslator } from "next-intl";
import he from "@/messages/he.json";
import en from "@/messages/en.json";

const serverFetch = vi.fn();
vi.mock("@/lib/server-fetch", () => ({ serverFetch: (...args) => serverFetch(...args) }));
vi.mock("@/lib/env", () => ({ API_URL: "https://api.example.test", SITE_URL: "https://x.test" }));

import { holidayOrderByLine, loadHolidayOrderBy } from "@/lib/holiday-order-by";

const tHe = createTranslator({ locale: "he", messages: he, namespace: "holiday_pages" });
const tEn = createTranslator({ locale: "en", messages: en, namespace: "holiday_pages" });
const line = (open_until, locale = "he") => holidayOrderByLine({ open_until }, locale, locale === "he" ? tHe : tEn)?.text;

beforeEach(() => serverFetch.mockReset());
afterEach(() => vi.useRealTimers());

describe("holidayOrderByLine", () => {
  it.each([
    ["2027-02-10T08:00:00Z", "הזמנה עד ד׳ 10.2 ב-10:00"],
    ["2027-02-10T07:00:00Z", "הזמנה עד ד׳ 10.2 ב-9:00"],
    ["2027-02-10T22:00:00Z", "הזמנה עד ד׳ 10.2"], // 00:00 of Thursday: the end of Wednesday
    ["2027-02-10T21:59:00Z", "הזמנה עד ד׳ 10.2"], // 23:59
    ["2027-06-09T21:00:00Z", "הזמנה עד ד׳ 9.6"], // midnight in summer time
    [null, "ההזמנות לחג נסגרו"],
  ])("%s → %s", (openUntil, text) => {
    expect(line(openUntil)).toBe(text);
  });

  it("says which lines are closed, for the quieter colour", () => {
    expect(holidayOrderByLine({ open_until: null }, "he", tHe)?.closed).toBe(true);
    expect(holidayOrderByLine({ open_until: "2027-02-10T08:00:00Z" }, "he", tHe)?.closed).toBe(false);
  });

  it("in English", () => {
    expect(line("2027-02-10T22:00:00Z", "en")).toBe("Order by Wed, Feb 10");
  });

  it("no data or a broken date: no line", () => {
    expect(holidayOrderByLine(undefined, "he", tHe)).toBeNull();
    expect(holidayOrderByLine({ open_until: "nonsense" }, "he", tHe)).toBeNull();
  });
});

describe("loadHolidayOrderBy", () => {
  it("asks once for every card, and not at all for none", async () => {
    serverFetch.mockResolvedValue({ ok: true, json: async () => ({ a: { open_until: null } }) });
    expect(await loadHolidayOrderBy([], "2027-01-23")).toEqual({});
    expect(serverFetch).not.toHaveBeenCalled();
    expect(await loadHolidayOrderBy([{ id: "a" }, { id: "b" }], "2027-01-23")).toEqual({ a: { open_until: null } });
    expect(serverFetch.mock.calls[0][0]).toBe(
      "https://api.example.test/producers/holiday-order-by?holiday=2027-01-23&id=a&id=b",
    );
  });

  it("drops a moment that passed while the answer sat in the cache", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-01-20T10:00:00Z"));
    const [past, ahead] = ["2027-01-20T09:59:00Z", "2027-01-20T10:01:00Z"];
    serverFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ a: { open_until: past }, b: { open_until: ahead }, c: { open_until: null } }),
    });
    const lines = await loadHolidayOrderBy([{ id: "a" }], "2027-01-23");
    expect(Object.keys(lines)).toEqual(["b", "c"]);
  });

  it("a failed read hides the lines and never the page", async () => {
    serverFetch.mockResolvedValueOnce({ ok: false });
    expect(await loadHolidayOrderBy([{ id: "a" }], "2027-01-23")).toEqual({});
    serverFetch.mockRejectedValueOnce(new Error("down"));
    expect(await loadHolidayOrderBy([{ id: "a" }], "2027-01-23")).toEqual({});
  });
});
