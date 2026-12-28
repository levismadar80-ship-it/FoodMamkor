import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { loadSettings, pendingCount } = vi.hoisted(() => ({ loadSettings: vi.fn(), pendingCount: vi.fn() }));
vi.mock("@/lib/product-orders", () => ({
  ORDERS_CHANGED_EVENT: "product-orders-changed",
  loadSettings,
  pendingCount,
}));

import { useOrdersTab } from "@/lib/use-orders-tab";

const open = (options = {}) => renderHook(() => useOrdersTab({ enabled: true, refreshKey: "a", ...options }));

describe("the «הזמנות» tab when a read fails", () => {
  beforeEach(() => {
    loadSettings.mockReset().mockResolvedValue({});
    pendingCount.mockReset().mockResolvedValue(2);
  });

  it("stays on when only the count of waiting orders fails", async () => {
    pendingCount.mockRejectedValue(new Error("down"));
    const { result } = open();
    await waitFor(() => expect(pendingCount).toHaveBeenCalled());
    await waitFor(() => expect(result.current).toEqual({ visible: true, pending: 0 }));
  });

  it("is not shown when ordering is off on the server", async () => {
    loadSettings.mockResolvedValue(null);
    const { result } = open();
    await waitFor(() => expect(loadSettings).toHaveBeenCalled());
    await act(async () => { await loadSettings.mock.results[0].value; });
    expect(result.current.visible).toBe(false);
    expect(pendingCount).not.toHaveBeenCalled();
  });

  it("keeps the last count when a later read of it fails", async () => {
    const { result } = open();
    await waitFor(() => expect(result.current.pending).toBe(2));
    pendingCount.mockRejectedValue(new Error("down"));
    act(() => window.dispatchEvent(new Event("product-orders-changed")));
    await waitFor(() => expect(pendingCount).toHaveBeenCalledTimes(2));
    await act(async () => { await pendingCount.mock.results[1].value.catch(() => {}); });
    expect(result.current).toEqual({ visible: true, pending: 2 });
  });
});
