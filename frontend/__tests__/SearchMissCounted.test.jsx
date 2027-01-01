import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { resetSearchMisses, useSearchMiss } from "@/lib/use-search-miss";

// A search that found nothing is counted once, when the box closes over it.
const words = () => fetch.mock.calls.map(([, init]) => JSON.parse(init.body).q);
const box = (open, missed) =>
  renderHook(({ o, w }) => useSearchMiss(o, w), { initialProps: { o: open, w: missed } });

describe("useSearchMiss", () => {
  beforeEach(() => {
    resetSearchMisses();
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve()));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("sends the last words when the box closes, not each letter", () => {
    const { rerender } = box(true, "קינ");
    rerender({ o: true, w: "קינואה" });
    expect(words()).toEqual([]);
    rerender({ o: false, w: null });
    expect(words()).toEqual(["קינואה"]);
    expect(fetch.mock.calls[0][0]).toBe("/api/search/miss");
  });

  it("sends when the search screen itself goes away", () => {
    box(true, "קינואה").unmount();
    expect(words()).toEqual(["קינואה"]);
  });

  it("sends nothing after the words found something", () => {
    const { rerender } = box(true, "קינ");
    rerender({ o: true, w: null });
    rerender({ o: false, w: null });
    expect(words()).toEqual([]);
  });

  it("leaves words that go on to the list to the list's own count", () => {
    const { rerender, result } = box(true, "קינואה");
    result.current("קינואה");
    rerender({ o: false, w: null });
    expect(words()).toEqual([]);
  });

  it("still counts them when another search is chosen instead", () => {
    const { rerender, result } = box(true, "קינואה");
    result.current("גבינות");
    rerender({ o: false, w: null });
    expect(words()).toEqual(["קינואה"]);
  });

  it("sends the same words once in a page load", () => {
    box(true, "Quinoa").unmount();
    box(true, "quinoa").unmount();
    expect(words()).toEqual(["Quinoa"]);
  });

  it("sends long words whole, and words the server would refuse not at all", () => {
    const most = `${"Quinoa סגולה ".repeat(14)}050-1234567890123`.slice(0, 200);
    box(true, most).unmount();
    box(true, "ש".repeat(200)).unmount();
    box(true, `${"ש".repeat(200)} 050-1234567`).unmount();
    expect(words()).toEqual([most, "ש".repeat(200)]);
  });
});
