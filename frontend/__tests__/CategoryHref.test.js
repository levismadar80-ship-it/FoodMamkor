/**
 * MEH-4605 — one link for a category: lib/region-pages.js categoryHref, fed
 * on the server by lib/landing-listing.js categoryTotals.
 *
 * What can fail silently, so each gets an assertion:
 *   1. A link to /producers/<slug> under REGION_PAGE_MIN — that page answers a
 *      real 404 (middleware categoryPageExists), a dead internal link.
 *   2. A link to the category page from an UNKNOWN count (a failed read).
 *   3. A reserved slug (diet/holiday/region) — another route owns that path.
 *   4. categoryTotals reading something other than the gate's own count, or
 *      throwing (it must fail open to 0 → the always-200 list).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/env", () => ({
  SITE_URL: "https://mehamakor.co.il",
  API_URL: "https://api.example.test",
}));

const serverFetch = vi.fn();
vi.mock("@/lib/server-fetch", () => ({
  serverFetch: (...args) => serverFetch(...args),
}));

import { REGION_PAGE_MIN, RESERVED_CATEGORY_SLUGS, categoryHref } from "@/lib/region-pages";
import { categoryTotals, fetchListing } from "@/lib/landing-listing";

describe("categoryHref", () => {
  const dairy = { id: 12, slug: "dairy" };

  it("the category page at and above the gate", () => {
    expect(categoryHref(dairy, REGION_PAGE_MIN)).toBe("/producers/dairy");
    expect(categoryHref(dairy, 40)).toBe("/producers/dairy");
  });

  it("the filtered list under the gate — the category page is a 404 there", () => {
    expect(categoryHref(dairy, REGION_PAGE_MIN - 1)).toBe("/producers?category=12");
    expect(categoryHref(dairy, 0)).toBe("/producers?category=12");
  });

  it("the filtered list when the count is unknown", () => {
    expect(categoryHref(dairy, undefined)).toBe("/producers?category=12");
    expect(categoryHref(dairy, null)).toBe("/producers?category=12");
    expect(categoryHref(dairy, NaN)).toBe("/producers?category=12");
  });

  it("the filtered list for a category with no slug", () => {
    expect(categoryHref({ id: 12 }, 40)).toBe("/producers?category=12");
    expect(categoryHref({ id: 12, slug: "" }, 40)).toBe("/producers?category=12");
  });

  it.each(RESERVED_CATEGORY_SLUGS)("never /producers/%s — a reserved segment", (slug) => {
    expect(categoryHref({ id: 3, slug }, 40)).toBe("/producers?category=3");
  });

  it("encodes the id of the fallback", () => {
    expect(categoryHref({ id: "a b&c" }, null)).toBe("/producers?category=a%20b%26c");
  });
});

describe("categoryTotals", () => {
  beforeEach(() => {
    serverFetch.mockReset();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  const answer = (total) => ({
    ok: true,
    status: 200,
    headers: { get: (h) => (h.toLowerCase() === "x-total-count" ? String(total) : null) },
    json: async () => [],
  });

  it("reads the category page's own gate count, keyed by id", async () => {
    serverFetch.mockResolvedValue(answer(7));
    await expect(categoryTotals([{ id: 12, slug: "dairy" }])).resolves.toEqual({ 12: 7 });
    const [url] = serverFetch.mock.calls[0];
    expect(url).toBe("https://api.example.test/producers?category=12&limit=1&offset=0");
  });

  // MEH-4637: the category page and its count share one cache: an hour under
  // the "producers" tag, dropped together when a business changes.
  it("caches the count exactly like the category page does (same lifetime, same tag)", async () => {
    serverFetch.mockResolvedValue(answer(7));
    await categoryTotals([{ id: 12, slug: "dairy" }]);
    expect(serverFetch.mock.calls[0][1]).toEqual({ next: { revalidate: 3600, tags: ["producers"] } });
    serverFetch.mockClear();
    serverFetch.mockResolvedValue(answer(7));
    await fetchListing("category=12", 1);
    expect(serverFetch.mock.calls[0][1]).toEqual({ next: { revalidate: 3600, tags: ["producers"] } });
  });

  it("fails open to 0 on a failed read, never throws", async () => {
    serverFetch.mockResolvedValue({ ok: false, status: 503, statusText: "x", headers: { get: () => null } });
    await expect(categoryTotals([{ id: 12, slug: "dairy" }])).resolves.toEqual({ 12: 0 });
  });

  it("no read for a category without an id or a slug, nor for none", async () => {
    await expect(categoryTotals([{ id: 12 }, { slug: "x" }, null])).resolves.toEqual({});
    await expect(categoryTotals(undefined)).resolves.toEqual({});
    expect(serverFetch).not.toHaveBeenCalled();
  });
});
