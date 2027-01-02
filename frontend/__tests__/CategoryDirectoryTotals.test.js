// Directory counts must distinguish unknown from confirmed empty. Legacy link
// consumers keep the existing fail-open zero and cache contract.
// MEH-4467: one read of the catalog gives every count, so they are known
// together or not at all.
import { afterEach, describe, expect, it, vi } from "vitest";
import { categoryTotals } from "@/lib/landing-listing";
import { serverFetch } from "@/lib/server-fetch";
import { PRODUCERS_TAG, PRODUCER_REVALIDATE_S } from "@/lib/producer-cache";

vi.mock("@/lib/server-fetch", () => ({ serverFetch: vi.fn() }));
vi.mock("@/lib/env", () => ({ API_URL: "https://mock.test" }));

const rows = [{ id: 1, slug: "bread" }, { id: 2, slug: "dairy" }];
const directory = { directory: true };
const business = (...ids) => ({ id: ids.join("-"), categories: ids.map((id) => ({ id })) });
const catalog = (...businesses) => new Response(JSON.stringify(businesses));
const unavailable = () => new Response("[]", { status: 503 });

afterEach(() => {
  vi.resetAllMocks();
});

describe("category directory totals", () => {
  it("uses the error path if the catalog is unavailable, but preserves fallback for legacy links", async () => {
    serverFetch.mockImplementation(async () => unavailable());
    await expect(categoryTotals(rows, directory)).rejects.toThrow("Category directory counts unavailable");
    await expect(categoryTotals(rows)).resolves.toEqual({ 1: 0, 2: 0 });
  });

  it("counts every category from one cached read, a business with two categories in both", async () => {
    serverFetch.mockResolvedValueOnce(catalog(business(1), business(1, 2), business(3)));
    await expect(categoryTotals(rows, directory)).resolves.toEqual({ 1: 2, 2: 1 });
    expect(serverFetch).toHaveBeenCalledTimes(1);
    expect(serverFetch.mock.calls[0][0]).toBe("https://mock.test/producers?sort=newest&limit=100&offset=0");
    expect(serverFetch.mock.calls[0][1]).toMatchObject({ next: { revalidate: PRODUCER_REVALIDATE_S, tags: [PRODUCERS_TAG] } });
  });

  it("a catalog cut in the middle is unknown, not a smaller number", async () => {
    const full = Array.from({ length: 100 }, (_x, i) => ({ ...business(1), id: i }));
    serverFetch.mockResolvedValueOnce(catalog(...full)).mockResolvedValueOnce(unavailable());
    await expect(categoryTotals(rows, directory)).rejects.toThrow("Category directory counts unavailable");
  });

  it("returns all confirmed counts including zero, and accepts a genuinely empty category list", async () => {
    serverFetch.mockResolvedValueOnce(catalog());
    await expect(categoryTotals(rows, directory)).resolves.toEqual({ 1: 0, 2: 0 });
    await expect(categoryTotals([], directory)).resolves.toEqual({});
  });
});
