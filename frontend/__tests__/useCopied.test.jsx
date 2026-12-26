// The one «הועתק» state (lib/use-copied.js) behind every copy button.
import { Activity } from "react";
import { act, render, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import useCopied, { COPIED_MS } from "@/lib/use-copied";

const copyText = vi.hoisted(() => vi.fn());
vi.mock("@/lib/clipboard", () => ({ copyText }));

beforeEach(() => {
  vi.useFakeTimers();
  copyText.mockReset().mockResolvedValue(true);
});
afterEach(() => vi.useRealTimers());

const tap = (result, ...args) => act(async () => result.current.copy(...args));
const wait = (ms) => act(() => vi.advanceTimersByTime(ms));

describe("useCopied", () => {
  it("calls the clipboard inside the tap itself, before any await", () => {
    const { result } = renderHook(() => useCopied());
    act(() => {
      result.current.copy("x");
      expect(copyText).toHaveBeenCalledWith("x");
    });
  });

  it("says copied for two seconds, then goes back", async () => {
    const { result } = renderHook(() => useCopied());
    expect(await tap(result, "x")).toBe(true);
    expect(result.current.copied).toBe(true);
    wait(COPIED_MS - 1);
    expect(result.current.copied).toBe(true);
    wait(1);
    expect(result.current.copied).toBe(false);
  });

  it("a second tap starts the time again", async () => {
    const { result } = renderHook(() => useCopied());
    await tap(result, "x");
    wait(COPIED_MS - 500);
    await tap(result, "x");
    wait(COPIED_MS - 1);
    expect(result.current.copied).toBe(true);
  });

  it("a failed copy answers false, stays failed, and the next good one clears it", async () => {
    copyText.mockResolvedValueOnce(false);
    const { result } = renderHook(() => useCopied());
    expect(await tap(result, "x")).toBe(false);
    expect(result.current).toMatchObject({ copied: false, failed: true });
    wait(60_000);
    expect(result.current.failed).toBe(true);
    await tap(result, "x");
    expect(result.current).toMatchObject({ copied: true, failed: false });
  });

  it("with several buttons, only the last one tapped is marked", async () => {
    const { result } = renderHook(() => useCopied());
    await tap(result, "x", "link");
    expect(result.current.copiedKey).toBe("link");
    await tap(result, "y", "message");
    expect(result.current.copiedKey).toBe("message");
  });

  it("ms: null keeps the state", async () => {
    const { result } = renderHook(() => useCopied({ ms: null }));
    await tap(result, "x");
    wait(60_000);
    expect(result.current.copied).toBe(true);
  });

  it("reset drops an answer that is still on its way", async () => {
    let answer;
    copyText.mockReturnValueOnce(new Promise((r) => { answer = r; }));
    const { result } = renderHook(() => useCopied());
    let pending;
    act(() => { pending = result.current.copy("old link"); });
    act(() => result.current.reset());
    await act(async () => { answer(true); await pending; });
    expect(result.current).toMatchObject({ copied: false, failed: false });
  });
});

// Next keeps the page she left alive but hidden (cacheComponents).
it("a page she left and came back to does not still say copied", async () => {
  let hook;
  const Button = () => ((hook = useCopied()), null);
  const page = (mode) => <Activity mode={mode}><Button /></Activity>;
  const { rerender } = render(page("visible"));
  await act(async () => hook.copy("x"));
  expect(hook.copied).toBe(true);
  rerender(page("hidden"));
  rerender(page("visible"));
  expect(hook.copied).toBe(false);
});

it("a failure names the button it belongs to", async () => {
  copyText.mockResolvedValue(false);
  const { result } = renderHook(() => useCopied({ ms: null }));
  await tap(result, "x", "link");
  expect(result.current.failedKey).toBe("link");
  expect(result.current.copiedKey).toBe(null);
});
