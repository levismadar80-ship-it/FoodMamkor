/**
 * Module:   readAllMatches.test
 * Purpose:  A filtered /producers list holds every business that fits, also
 *           past one server page, and costs one request when one page is enough.
 * Related:  lib/read-all-matches.js.
 * History:  MEH-4467 (creation).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import api from "@/lib/api";
import { CATALOG_PAGE_MAX } from "@/lib/catalog-complete";
import { readAllMatches } from "@/lib/read-all-matches";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));

const rows = (from, to) => Array.from({ length: to - from }, (_, i) => ({ id: from + i }));
/** A server holding `all`, answering a page at a time. */
function serve(all, { total = all.length } = {}) {
  api.get.mockImplementation(async (_url, { params }) => ({
    data: all.slice(params.offset, params.offset + params.limit),
    headers: total === null ? {} : { "x-total-count": String(total) },
  }));
}
const always = () => true;

describe("readAllMatches", () => {
  beforeEach(() => { api.get.mockReset(); });

  it.each([0, 1, 7])("%i businesses: one request", async (n) => {
    serve(rows(0, n));
    const { items } = await readAllMatches({ city: "חיפה" }, always);
    expect(items).toHaveLength(n);
    expect(api.get).toHaveBeenCalledTimes(1);
    expect(api.get.mock.calls[0][1].params).toMatchObject({ city: "חיפה", offset: 0 });
  });

  it("exactly one full page is still one request when the total says so", async () => {
    serve(rows(0, CATALOG_PAGE_MAX));
    expect((await readAllMatches({}, always)).items).toHaveLength(CATALOG_PAGE_MAX);
    expect(api.get).toHaveBeenCalledTimes(1);
  });

  it("reads on past a full page, with and without a total", async () => {
    const all = rows(0, CATALOG_PAGE_MAX + 30);
    for (const total of [all.length, null]) {
      api.get.mockReset();
      serve(all, { total });
      expect((await readAllMatches({ sort: "new" }, always)).items).toEqual(all);
      expect(api.get).toHaveBeenCalledTimes(2);
      expect(api.get.mock.calls[1][1].params).toMatchObject({ sort: "new", offset: CATALOG_PAGE_MAX });
    }
  });

  it("a business that slid onto the next page is shown once", async () => {
    const first = rows(0, CATALOG_PAGE_MAX);
    api.get
      .mockResolvedValueOnce({ data: first, headers: { "x-total-count": String(CATALOG_PAGE_MAX + 2) } })
      .mockResolvedValueOnce({ data: [first.at(-1), { id: 900 }], headers: {} });
    const { items } = await readAllMatches({}, always);
    expect(items.map((r) => r.id)).toEqual([...first.map((r) => r.id), 900]);
  });

  it("stops when the visitor changed the filters", async () => {
    serve(rows(0, CATALOG_PAGE_MAX * 3));
    await readAllMatches({}, () => false);
    expect(api.get).toHaveBeenCalledTimes(1);
  });

  it("a page that fails fails the read, so a short list never looks full", async () => {
    api.get
      .mockResolvedValueOnce({ data: rows(0, CATALOG_PAGE_MAX), headers: { "x-total-count": "500" } })
      .mockRejectedValueOnce(new Error("offline"));
    await expect(readAllMatches({}, always)).rejects.toThrow("offline");
  });
});
