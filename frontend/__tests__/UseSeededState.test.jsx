// MEH-4467: lib/use-seeded-state — re-seed on a new seed value, keep edits otherwise.
import { describe, it, expect } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useSeededState } from "@/lib/use-seeded-state";

describe("useSeededState", () => {
  it("keeps an edit while the seed key is equal, and re-seeds when it changes", () => {
    const { result, rerender } = renderHook(({ seed }) => useSeededState(seed, () => `from ${seed}`), {
      initialProps: { seed: "a" },
    });
    expect(result.current[0]).toBe("from a");
    act(() => result.current[1]("edited"));
    rerender({ seed: "a" });
    expect(result.current[0]).toBe("edited");
    rerender({ seed: "b" });
    expect(result.current[0]).toBe("from b");
  });
});
