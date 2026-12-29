// MEH-4467: lib/use-seeded-state — re-seed on a new seed value, keep edits otherwise.
import { describe, it, expect } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useSeededDraft, useSeededState } from "@/lib/use-seeded-state";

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

// MEH-4467: an editor's draft. The answer to a save replaces the form only
// while the form is still what was seeded or what was sent.
describe("useSeededDraft", () => {
  const how = (/** @type {string} */ seed) => ({ make: () => `from ${seed}`, toKey: (/** @type {string} */ s) => s });

  it("re-seeds a form nobody touched", () => {
    const { result, rerender } = renderHook(({ seed }) => useSeededDraft(seed, how(seed)), { initialProps: { seed: "a" } });
    rerender({ seed: "b" });
    expect(result.current[0]).toBe("from b");
  });

  it("takes the stored value when the form is still what was sent", () => {
    const { result, rerender } = renderHook(({ seed }) => useSeededDraft(seed, how(seed)), { initialProps: { seed: "a" } });
    act(() => result.current[1]("typed"));
    act(() => result.current[2]("typed"));
    rerender({ seed: "stored" });
    expect(result.current[0]).toBe("from stored");
  });

  it("keeps what she typed while the save was on its way", () => {
    const { result, rerender } = renderHook(({ seed }) => useSeededDraft(seed, how(seed)), { initialProps: { seed: "a" } });
    act(() => result.current[1]("sent"));
    act(() => result.current[2]("sent"));
    act(() => result.current[1]("sent and more"));
    rerender({ seed: "sent" });
    expect(result.current[0]).toBe("sent and more");
  });

  it("keeps a change back to the old value made while the save was on its way", () => {
    const { result, rerender } = renderHook(({ seed }) => useSeededDraft(seed, how(seed)), { initialProps: { seed: "a" } });
    act(() => result.current[1]("B"));
    act(() => result.current[2]("B"));
    act(() => result.current[1]("from a"));
    rerender({ seed: "B" });
    expect(result.current[0]).toBe("from a");
  });

  // use-seen moves with the seed, so an edit made against a value she never
  // saw is not kept (it would overwrite the other card's change unasked).
  it("follows a seed another card moved, after a failed save as with none", () => {
    const { result, rerender } = renderHook(({ seed }) => useSeededDraft(seed, how(seed)), { initialProps: { seed: "a" } });
    act(() => result.current[1]("mine"));
    act(() => result.current[2]("mine"));
    act(() => result.current[2](null));
    rerender({ seed: "other card" });
    expect(result.current[0]).toBe("from other card");
  });
});
