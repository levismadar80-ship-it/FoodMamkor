// MEH-4002 — the order sheet shuts when the cart empties, so a later «הוספה»
// does not pop it open by itself (the page renders it only while count > 0).
import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";

import useOrderSheetOpen from "@/lib/use-order-sheet-open";

describe("useOrderSheetOpen", () => {
  it("starts closed and opens on request", () => {
    const { result } = renderHook(({ count }) => useOrderSheetOpen(count), { initialProps: { count: 2 } });
    expect(result.current[0]).toBe(false);
    act(() => result.current[1](true));
    expect(result.current[0]).toBe(true);
  });

  it("stays open while the cart still has items", () => {
    const { result, rerender } = renderHook(({ count }) => useOrderSheetOpen(count), { initialProps: { count: 2 } });
    act(() => result.current[1](true));
    rerender({ count: 1 });
    expect(result.current[0]).toBe(true);
  });

  it("shuts when the cart empties, and a new pick after that does not reopen it", () => {
    const { result, rerender } = renderHook(({ count }) => useOrderSheetOpen(count), { initialProps: { count: 1 } });
    act(() => result.current[1](true));
    rerender({ count: 0 });
    expect(result.current[0]).toBe(false);
    rerender({ count: 1 });
    expect(result.current[0]).toBe(false);
  });
});
