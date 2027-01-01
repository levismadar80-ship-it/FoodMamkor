/**
 * MEH-4821: the text pages agents read (/llms.txt, /llms-full.txt and the .md
 * twin of a business) refresh when a business saves, like its own page.
 */
import { expect, it, vi } from "vitest";

const { cacheLife, cacheTag } = vi.hoisted(() => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheLife, cacheTag }));
vi.mock("@/lib/all-producers", () => ({ fetchAllProducers: async () => [] }));

it("the catalog carries the tag the backend refreshes on save", async () => {
  const { catalogForCache } = await import("@/lib/catalog-for-cache");
  const { PRODUCERS_TAG } = await import("@/lib/producer-cache");
  await catalogForCache();
  expect(cacheTag).toHaveBeenCalledWith(PRODUCERS_TAG);
});
