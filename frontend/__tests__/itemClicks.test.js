import { describe, it, expect, vi, beforeEach } from "vitest";
import { trackItemClick, resetItemClicks } from "@/lib/item-clicks";

// MEH-4623 — one beacon per item per page load, nothing for an empty item.
describe("trackItemClick", () => {
  beforeEach(() => {
    resetItemClicks();
    globalThis.fetch = vi.fn(() => Promise.resolve({ ok: true }));
  });

  it("sends kind and item once per item", () => {
    trackItemClick("p1", { kind: "photo", item: "https://x/1.jpg" });
    trackItemClick("p1", { kind: "photo", item: "https://x/1.jpg" });
    trackItemClick("p1", { kind: "product", item: "abc" });
    expect(fetch).toHaveBeenCalledTimes(2);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("/api/producers/p1/item-click");
    expect(JSON.parse(init.body)).toEqual({ kind: "photo", item: "https://x/1.jpg" });
    expect(init.keepalive).toBe(true);
  });

  it("sends nothing without a business or an item", () => {
    trackItemClick(null, { kind: "product", item: "abc" });
    trackItemClick("p1", { kind: "photo", item: "  " });
    trackItemClick("p1", { kind: "photo", item: undefined });
    expect(fetch).not.toHaveBeenCalled();
  });
});
