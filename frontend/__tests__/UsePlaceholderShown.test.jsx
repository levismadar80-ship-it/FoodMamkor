/** MEH-3068: a second placeholder skips its wait only when the first was seen. */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, renderHook, screen } from "@testing-library/react";
import { usePlaceholderShown, useEntryPlaceholderShown } from "@/lib/use-placeholder-shown";

let seen;
beforeEach(() => {
  vi.useFakeTimers();
  seen = false;
  document.body.innerHTML = `<main id="main-content"><div class="skeleton-box" data-testid="box"></div></main>`;
  screen.getByTestId("box").checkVisibility = () => seen;
});
afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
});
const pass = (ms) => act(() => vi.advanceTimersByTime(ms));

describe("usePlaceholderShown", () => {
  it("a wait that ends before the placeholder was seen answers no", () => {
    const { result, rerender } = renderHook(({ w }) => usePlaceholderShown(w), { initialProps: { w: true } });
    pass(200);
    rerender({ w: false });
    seen = true;
    pass(500);
    expect(result.current).toBe(false);
  });

  it("a placeholder that was seen stays remembered after the wait", () => {
    const { result, rerender } = renderHook(({ w }) => usePlaceholderShown(w), { initialProps: { w: true } });
    seen = true;
    pass(60);
    rerender({ w: false });
    expect(result.current).toBe(true);
  });
});

describe("useEntryPlaceholderShown", () => {
  it("holds for the entry page only, also when coming back to it", () => {
    seen = true;
    const { result, rerender } = renderHook(({ w, p }) => useEntryPlaceholderShown(w, p), { initialProps: { w: true, p: "/a" } });
    pass(60);
    rerender({ w: false, p: "/a" });
    expect(result.current).toBe(true);
    rerender({ w: false, p: "/b" });
    expect(result.current).toBe(false);
    rerender({ w: false, p: "/a" });
    expect(result.current).toBe(false);
  });
});
