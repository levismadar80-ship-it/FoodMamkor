// The holiday shelf's server read (lib/holiday-shelf-ssr.js, 05/12): a seed
// only when every read answered, so a failed read leaves the browser to try.
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("next/cache", () => ({ cacheLife: () => {} }));
const serverFirstJson = vi.fn();
vi.mock("@/lib/server-first-json", () => ({ serverFirstJson: (...a) => serverFirstJson(...a) }));
const getActiveHoliday = vi.fn();
vi.mock("@/lib/holidays", () => ({ getActiveHoliday: (...a) => getActiveHoliday(...a) }));

import { fetchHolidayShelfSeed } from "@/lib/holiday-shelf-ssr";

const CHANUKA = { key: "chanuka", upcoming: true, searchParams: { q: "שמן זית" }, categorySlug: "oil" };

beforeEach(() => {
  serverFirstJson.mockReset();
  getActiveHoliday.mockReset();
});

describe("fetchHolidayShelfSeed", () => {
  it("no holiday → null, and nothing is read", async () => {
    getActiveHoliday.mockReturnValue(null);
    expect(await fetchHolidayShelfSeed()).toBeNull();
    expect(serverFirstJson).not.toHaveBeenCalled();
  });

  it("every read answers → a seed with the key, «upcoming» and the category link", async () => {
    getActiveHoliday.mockReturnValue(CHANUKA);
    serverFirstJson.mockImplementation(async (path) => (path === "/categories" ? [{ id: 19, slug: "oil" }] : []));
    const seed = await fetchHolidayShelfSeed();
    expect(seed?.asOf).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(seed).toMatchObject({ key: "chanuka", upcoming: true, href: "/producers?category=19", rows: [] });
    expect(serverFirstJson.mock.calls.map(([path]) => path)).toEqual([
      "/categories",
      "/producers?category=19&limit=20",
      "/producers?q=%D7%A9%D7%9E%D7%9F+%D7%96%D7%99%D7%AA&limit=20",
    ]);
  });

  it("one read fails → null, so the browser reads the shelf itself", async () => {
    getActiveHoliday.mockReturnValue(CHANUKA);
    serverFirstJson.mockImplementation(async (path) => (path === "/categories" ? [{ id: 19, slug: "oil" }] : null));
    expect(await fetchHolidayShelfSeed()).toBeNull();
  });
});
