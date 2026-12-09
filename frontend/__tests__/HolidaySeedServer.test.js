/**
 * MEH-3993, 05/12 — lib/holiday-shelf-ssr.js: the home page decides the holiday and
 * reads its shelf rows on the server, so the shelf is in the first HTML.
 *
 * serverFirstJson is the mock; the holiday table and the row rules are real.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const serverFirstJson = vi.fn();
vi.mock("@/lib/server-first-json", () => ({ serverFirstJson: (...a) => serverFirstJson(...a) }));
vi.mock("next/cache", () => ({ cacheLife: () => {} }));

const { buildHolidaySeed } = await import("@/lib/holiday-shelf-ssr");
const { getActiveHoliday } = await import("@/lib/holidays");

// 05/12/2026 10:00 Israel — Hanukkah (chanuka) is on; 15/08 nothing is.
const IN_HANUKKAH = new Date("2026-12-05T08:00:00Z");
const NO_HOLIDAY = new Date("2026-08-15T08:00:00Z");
const row = (i) => ({ id: `00000000-0000-4000-8000-00000000000${i}`, name: `בית בד ${i}`, slug: `oil-${i}`, delivery_areas: [] });

/** @param {Record<string, any>} answers path → body (null = the read failed) */
function answer(answers) {
  serverFirstJson.mockImplementation(async (path) => {
    const key = Object.keys(answers).find((k) => path.startsWith(k));
    return key === undefined ? null : answers[key];
  });
}

beforeEach(() => {
  serverFirstJson.mockReset();
});

describe("buildHolidaySeed (MEH-3993, 05/12)", () => {
  it("control: the fixture date really is inside Hanukkah, and the other one is not", () => {
    expect(getActiveHoliday(null, IN_HANUKKAH)?.key).toBe("chanuka");
    expect(getActiveHoliday(null, NO_HOLIDAY)).toBeNull();
  });

  it("Hanukkah: the holiday, and its category rows with the same query the shelf asks for", async () => {
    answer({
      "/holiday-mode": { enabled: false },
      "/categories": [{ id: 19, slug: "oil" }],
      "/producers?category=19": [row(1), row(2), row(3), row(4), row(5)],
    });
    const seed = await buildHolidaySeed(IN_HANUKKAH);
    expect(seed.holiday.key).toBe("chanuka");
    expect(seed.shelf.query).toBe("category:oil");
    expect(seed.shelf.href).toBe("/producers?category=19");
    expect(seed.shelf.rows).toHaveLength(5);
    expect(seed.shelf.categoryCount).toBe(5);
    expect(serverFirstJson.mock.calls.map((c) => c[0])).toContain("/producers?category=19&limit=5");
  });

  it("no holiday: holiday null, and no rows are read", async () => {
    answer({ "/holiday-mode": { enabled: false } });
    const seed = await buildHolidaySeed(NO_HOLIDAY);
    expect(seed).toEqual({ day: "2026-08-15", holiday: null, shelf: null });
    expect(serverFirstJson.mock.calls.map((c) => c[0])).toEqual(["/holiday-mode"]);
  });

  it("the override could not be read → no seed at all, so the browser decides, as before", async () => {
    answer({ "/categories": [{ id: 19, slug: "oil" }], "/producers": [row(1), row(2), row(3)] });
    expect(await buildHolidaySeed(IN_HANUKKAH)).toBeNull();
  });

  it("the seed carries the Israel day it was decided for", async () => {
    answer({ "/holiday-mode": { enabled: false } });
    expect((await buildHolidaySeed(NO_HOLIDAY)).day).toBe("2026-08-15");
  });

  it("the admin override wins over the date", async () => {
    answer({ "/holiday-mode": { enabled: true, key: "shavuot" }, "/categories": [], "/producers": [] });
    const seed = await buildHolidaySeed(IN_HANUKKAH);
    expect(seed.holiday.key).toBe("shavuot");
  });

  it("a row read that fails is not frozen into the page: shelf null, so the browser reads it", async () => {
    answer({ "/holiday-mode": { enabled: false }, "/categories": [{ id: 19, slug: "oil" }], "/producers": null });
    const seed = await buildHolidaySeed(IN_HANUKKAH);
    expect(seed.holiday.key).toBe("chanuka");
    expect(seed.shelf).toBeNull();
  });
});
