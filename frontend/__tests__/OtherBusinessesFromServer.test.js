/**
 * MEH-4452 — the business page's «בתי עסק דומים» / «באזור» band is read on the
 * server with the page. Read in the browser, it arrived after the paint and
 * pushed the footer out of view (CLS 0.172 desktop / 0.353 mobile on a page
 * scrolled to its end). Two halves: the server reader returns both rows (or
 * null on a failed read, so the browser reads them as before), and the hook
 * makes no browser read when the server gave them.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";

const apiGet = vi.fn();
const serverFetch = vi.fn();

vi.mock("@/lib/sentry-capture", () => ({ captureMessage: vi.fn(), captureException: vi.fn() }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: { get: (...a) => apiGet(...a) } }));
vi.mock("@/lib/recently-viewed", () => ({ pushRecentlyViewed: vi.fn() }));
vi.mock("@/lib/server-fetch", () => ({ serverFetch: (...a) => serverFetch(...a) }));

const { useProducerData } = await import("@/app/[locale]/producer/[id]/hooks/useProducerData");
const { getOtherBusinesses } = await import("@/app/[locale]/[slug]/get-other-businesses");

const PRODUCER = { id: "p-1", name: "משק", city: "חדרה", categories: [{ id: 4, name: "ירקות" }] };
const card = (n) => ({ id: `o-${n}`, name: `עסק ${n}` });
const ok = (body) => ({ ok: true, status: 200, json: async () => body });

beforeEach(() => {
  apiGet.mockReset();
  serverFetch.mockReset();
  apiGet.mockResolvedValue({ data: [] });
});

describe("getOtherBusinesses (server)", () => {
  it("reads the similar row by category and the nearby row by city, excluding the business", async () => {
    serverFetch.mockImplementation(async (url) =>
      ok(url.includes("category=") ? [card(1), card(2), card(3)] : [card(4), card(5), card(6), card(7)]),
    );
    const rows = await getOtherBusinesses(PRODUCER);
    expect(rows.similar.map((p) => p.id)).toEqual(["o-1", "o-2", "o-3"]);
    expect(rows.nearby).toHaveLength(4);
    const urls = serverFetch.mock.calls.map(([u]) => u);
    expect(urls.some((u) => u.includes("category=4") && u.includes("exclude=p-1") && u.includes("limit=3"))).toBe(true);
    expect(urls.some((u) => u.includes(`city=${encodeURIComponent("חדרה")}`) && u.includes("exclude=p-1") && u.includes("limit=12"))).toBe(true);    // MEH-4637: both rows refresh with the business pages (same tag).
    expect(serverFetch.mock.calls.map(([, init]) => init?.next?.tags)).toEqual([["producers"], ["producers"]]);
  });

  it("two similar businesses are no row (the same three-or-none rule as the browser read)", async () => {
    serverFetch.mockImplementation(async (url) => ok(url.includes("category=") ? [card(1), card(2)] : []));
    expect((await getOtherBusinesses(PRODUCER)).similar).toEqual([]);
  });

  it("a failed read returns null, so the browser reads the rows itself", async () => {
    serverFetch.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });
    expect(await getOtherBusinesses(PRODUCER)).toBeNull();
  });
});

describe("useProducerData with the rows from the server", () => {
  const listCalls = () => apiGet.mock.calls.filter(([path]) => path === "/producers");

  it("seeds both rows and makes no browser read for them", () => {
    const initialOtherBusinesses = { similar: [card(1), card(2), card(3)], nearby: [card(4)] };
    const { result } = renderHook(() =>
      useProducerData({ params: { id: "p-1" }, initialProducer: PRODUCER, initialOtherBusinesses }),
    );
    expect(result.current.similarProducers).toHaveLength(3);
    expect(result.current.nearbyProducers).toHaveLength(1);
    expect(listCalls()).toHaveLength(0);
  });

  it("without them (a failed server read, or the /producer/<id> route) the browser reads both", () => {
    renderHook(() => useProducerData({ params: { id: "p-1" }, initialProducer: PRODUCER }));
    expect(listCalls()).toHaveLength(2);
  });
});
