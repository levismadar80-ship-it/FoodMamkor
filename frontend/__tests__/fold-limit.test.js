// A «show more» button never hides a single row (docs/DESIGN.md, 27/12/2026).
import { describe, it, expect } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { foldLimit, useFold } from "@/lib/fold-limit";

describe("foldLimit", () => {
  it.each([
    [0, 2, 2],
    [2, 2, 2],
    [3, 2, 3],
    [4, 2, 2],
    [23, 2, 2],
    [16, 15, 16],
  ])("%i rows, opens with %i → %i", (total, limit, shown) => {
    expect(foldLimit(total, limit)).toBe(shown);
  });
});

describe("useFold", () => {
  const fold = (total) => renderHook(({ n }) => useFold(n, 2), { initialProps: { n: total } });

  it("closed: two of four; opened: all of them", () => {
    const { result } = fold(4);
    expect(result.current.shown).toBe(2);
    act(() => result.current.showAll());
    expect(result.current.shown).toBe(Infinity);
  });

  it("a list that grows on the screen keeps its rows, and hides no single one", () => {
    const { result, rerender } = fold(0);
    rerender({ n: 3 });
    expect(result.current.shown).toBe(3);
    rerender({ n: 4 });
    expect(result.current.shown).toBe(4);
    rerender({ n: 23 });
    expect(result.current.shown).toBe(4);
  });
});
