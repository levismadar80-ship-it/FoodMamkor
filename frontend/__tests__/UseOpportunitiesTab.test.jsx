/**
 * MEH-4467 — whether «הזדמנויות» is in the phone's bottom bar: the server's
 * answer as it is, and one question from the browser only when there is none.
 */
import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useOpportunitiesTab } from "@/lib/use-opportunities-tab";

const server = { current: null };
vi.mock("@/lib/nav-supply-context", () => ({ useServerNavSupply: () => server.current }));
const get = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", () => ({ default: { get } }));

beforeEach(() => {
  get.mockReset();
});

describe("useOpportunitiesTab", () => {
  it.each([true, false])("the server said %s: the same from the first paint, and nothing is asked", (shown) => {
    server.current = shown;
    const { result } = renderHook(() => useOpportunitiesTab());
    expect(result.current).toBe(shown);
    expect(get).not.toHaveBeenCalled();
  });

  it("the server had no answer: no tab until the browser's own read says it joined", async () => {
    server.current = null;
    get.mockResolvedValue({ data: { shown: true } });
    const { result } = renderHook(() => useOpportunitiesTab());
    expect(result.current).toBe(false);
    await waitFor(() => expect(result.current).toBe(true));
    expect(get).toHaveBeenCalledExactlyOnceWith("/opportunities-tab");
  });

  it.each([
    ["fails", () => Promise.reject(new Error("offline"))],
    ["answers something else", () => Promise.resolve({ data: "nope" })],
  ])("the browser's read %s: no tab, and no error", async (_, answer) => {
    server.current = null;
    get.mockImplementation(answer);
    const { result } = renderHook(() => useOpportunitiesTab());
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1));
    expect(result.current).toBe(false);
  });
});
