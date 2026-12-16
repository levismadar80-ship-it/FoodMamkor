// MEH-4467: lib/use-keyed-read — one read per key, state derived by key.
import { describe, it, expect } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { useKeyedRead } from "@/lib/use-keyed-read";

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

describe("useKeyedRead", () => {
  it("a null key sends no read and stays loading", () => {
    let calls = 0;
    const { result } = renderHook(() => useKeyedRead(null, async () => { calls += 1; return 1; }));
    expect(result.current.loading).toBe(true);
    expect(calls).toBe(0);
  });

  it("a new key clears the old error on its first render and keeps the last data", async () => {
    const reads = [deferred(), deferred(), deferred()];
    let i = 0;
    const { result, rerender } = renderHook(({ k }) => useKeyedRead(k, () => reads[i++].promise), {
      initialProps: { k: "a" },
    });
    await act(async () => reads[0].resolve("first"));
    expect(result.current).toMatchObject({ data: "first", loading: false, error: null });

    rerender({ k: "b" });
    await act(async () => reads[1].reject(new Error("down")));
    expect(result.current.error).toBeInstanceOf(Error);
    expect(result.current.data).toBe("first");

    rerender({ k: "c" });
    expect(result.current).toMatchObject({ error: null, loading: true, data: "first" });
    await act(async () => reads[2].resolve("third"));
    expect(result.current).toMatchObject({ data: "third", loading: false });
  });

  it("an answer for a key that was left behind is dropped", async () => {
    const slow = deferred();
    const fast = deferred();
    const { result, rerender } = renderHook(({ k, p }) => useKeyedRead(k, () => p), {
      initialProps: { k: "old", p: slow.promise },
    });
    rerender({ k: "new", p: fast.promise });
    await act(async () => fast.resolve("new data"));
    await act(async () => slow.resolve("old data"));
    expect(result.current.data).toBe("new data");
  });

  it("setData takes a value or an updater, without a read", async () => {
    let calls = 0;
    const { result } = renderHook(() => useKeyedRead("k", async () => { calls += 1; return { n: 1 }; }));
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => result.current.setData((prev) => ({ n: prev.n + 1 })));
    expect(result.current.data).toEqual({ n: 2 });
    act(() => result.current.setData({ n: 9 }));
    expect(result.current.data).toEqual({ n: 9 });
    expect(calls).toBe(1);
  });

  it("the same key with a new read function does not read again", async () => {
    let calls = 0;
    const { result, rerender } = renderHook(() => useKeyedRead("same", async () => { calls += 1; return calls; }));
    await waitFor(() => expect(result.current.loading).toBe(false));
    rerender();
    rerender();
    expect(calls).toBe(1);
  });

  it("a failure for a key that was left behind is dropped", async () => {
    const slow = deferred();
    const fast = deferred();
    const { result, rerender } = renderHook(({ k, p }) => useKeyedRead(k, () => p), {
      initialProps: { k: "old", p: slow.promise },
    });
    rerender({ k: "new", p: fast.promise });
    await act(async () => fast.resolve("ok"));
    await act(async () => slow.reject(new Error("late")));
    expect(result.current).toMatchObject({ data: "ok", error: null });
  });
});
