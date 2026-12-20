// Directory counts must distinguish unknown from confirmed empty. Legacy link
// consumers keep the existing fail-open zero and cache contract.
import { afterEach, describe, expect, it, vi } from "vitest";
import { categoryTotals } from "@/lib/landing-listing";
import { serverFetch } from "@/lib/server-fetch";
import { PRODUCERS_TAG, PRODUCER_REVALIDATE_S } from "@/lib/producer-cache";

vi.mock("@/lib/server-fetch", () => ({ serverFetch: vi.fn() }));
vi.mock("@/lib/env", () => ({ API_URL: "https://mock.test" }));

const rows = [{ id: 1, slug: "bread" }, { id: 2, slug: "dairy" }];
const directory = { directory: true };
const ok = (total) => new Response("[]", { headers: { "x-total-count": String(total) } });
const unavailable = () => new Response("[]", { status: 503 });

afterEach(() => {
  vi.resetAllMocks();
});

describe("category directory totals", () => {
  it("uses the error path if every count is unavailable, but preserves fallback for legacy links", async () => {
    serverFetch.mockImplementation(async () => unavailable());
    await expect(categoryTotals(rows, directory)).rejects.toThrow("Category directory counts unavailable");
    await expect(categoryTotals(rows)).resolves.toEqual({ 1: 0, 2: 0 });
  });

  it("keeps confirmed positive tiles and omits failed counts without inventing zero", async () => {
    serverFetch.mockResolvedValueOnce(ok(4)).mockResolvedValueOnce(unavailable());
    await expect(categoryTotals(rows, directory)).resolves.toEqual({ 1: 4 });
    expect(serverFetch).toHaveBeenNthCalledWith(1, "https://mock.test/producers?category=1&limit=1&offset=0", {
      next: { revalidate: PRODUCER_REVALIDATE_S, tags: [PRODUCERS_TAG] },
    });
  });

  it("does not report a truly empty directory when the only known count is zero", async () => {
    serverFetch.mockResolvedValueOnce(ok(0)).mockResolvedValueOnce(unavailable());
    await expect(categoryTotals(rows, directory)).rejects.toThrow("Category directory counts unavailable");
  });

  it("returns all confirmed counts including zero, and accepts a genuinely empty category list", async () => {
    serverFetch.mockResolvedValueOnce(ok(0)).mockResolvedValueOnce(ok(0));
    await expect(categoryTotals(rows, directory)).resolves.toEqual({ 1: 0, 2: 0 });
    await expect(categoryTotals([], directory)).resolves.toEqual({});
  });
});
