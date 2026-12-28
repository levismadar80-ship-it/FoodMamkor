// MEH-4697 — useHomeOrders end to end through the real useUserApi: the read,
// the parse, the split into the bar and the shelf, the hint it leaves for the
// next visit, and the 404 of a deployment with ordering off. (The first build
// of this hook threw inside useUserApi, a transform with no view name; only a
// test through the real hook sees that.)
import { renderHook, waitFor } from "@testing-library/react";
import { SWRConfig } from "swr";
import { createElement } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";

const auth = { user: { id: "u1" }, loading: false };
vi.mock("@/lib/auth-context", () => ({ useAuth: () => auth }));
const apiGet = vi.fn();
vi.mock("@/lib/api", () => ({ default: { get: (...a) => apiGet(...a) } }));

import { useHomeOrders, ORDER_AGAIN_HINT_KEY } from "@/lib/use-home-orders";

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const order = (n, status) => ({
  id: uuid(n), producer_id: uuid(50 + n), status, fulfilment: "pickup",
  slot_start: "2026-12-18T10:00:00Z", slot_end: "2026-12-18T11:00:00Z",
  items: [{ product_id: uuid(100 + n), variant_id: null, name: "לחם", qty: 1, unit_price_agorot: 2000, price_unit: "unit", price_is_estimate: false, contains_alcohol: false }],
  estimated_total_agorot: 2000, final_total_agorot: null, delivery_fee_agorot: 0, delivery_city: null,
  customer_name: "יעל", note: null, proposal: null, created_at: `2026-12-1${n}T08:00:00Z`, expires_at: null,
  producer_name: `עסק ${n}`, phone_masked: "050-***-1234", pickup_code: null, can_cancel: false,
});

// A fresh SWR cache per test: one test's answer is never another's.
const wrapper = ({ children }) => createElement(SWRConfig, { value: { provider: () => new Map(), dedupingInterval: 0 } }, children);

beforeEach(() => {
  apiGet.mockReset();
  localStorage.clear();
  localStorage.setItem("token", "t");
  auth.user = { id: "u1" };
  auth.loading = false;
});

describe("useHomeOrders", () => {
  it("splits her orders into the running ones and the shelf, and leaves the hint", async () => {
    apiGet.mockResolvedValue({ data: { orders: [order(1, "confirmed"), order(2, "handed")] } });
    const { result } = renderHook(() => useHomeOrders(), { wrapper });
    await waitFor(() => expect(result.current.again).toHaveLength(1));
    expect(apiGet).toHaveBeenCalledWith("/users/me/product-orders", undefined);
    expect(result.current.active.map((o) => o.id)).toEqual([uuid(1)]);
    expect(result.current.again.map((o) => o.id)).toEqual([uuid(2)]);
    // eslint-disable-next-line no-restricted-syntax -- the test asserts the hint the hook writes
    await waitFor(() => expect(localStorage.getItem(ORDER_AGAIN_HINT_KEY)).toBe("1"));
  });

  it("ordering off (404) → nothing, and the hint is cleared", async () => {
    localStorage.setItem(ORDER_AGAIN_HINT_KEY, "1");
    apiGet.mockRejectedValue(Object.assign(new Error("404"), { response: { status: 404 } }));
    const { result } = renderHook(() => useHomeOrders(), { wrapper });
    // eslint-disable-next-line no-restricted-syntax -- the test asserts the hint the hook writes
    await waitFor(() => expect(localStorage.getItem(ORDER_AGAIN_HINT_KEY)).toBeNull());
    expect(result.current.active).toEqual([]);
    expect(result.current.again).toEqual([]);
    expect(result.current.reserve).toBe(false);
  });

  it("signed out → no request and no held space, even with last visit's hint", () => {
    localStorage.removeItem("token");
    localStorage.setItem(ORDER_AGAIN_HINT_KEY, "1");
    auth.user = null;
    const { result } = renderHook(() => useHomeOrders(), { wrapper });
    expect(apiGet).not.toHaveBeenCalled();
    expect(result.current.reserve).toBe(false);
    // eslint-disable-next-line no-restricted-syntax -- regression for a previously persisted bit, not just the masked snapshot
    expect(localStorage.getItem(ORDER_AGAIN_HINT_KEY)).toBeNull();
  });

  it("clears A's browser hint on logout and never reserves for B's first order response", async () => {
    let answerB;
    apiGet.mockResolvedValueOnce({ data: { orders: [order(2, "handed")] } })
      .mockImplementationOnce(() => new Promise((resolve) => { answerB = resolve; }));
    const { result, rerender } = renderHook(() => useHomeOrders(), { wrapper });
    await waitFor(() => expect(result.current.again).toHaveLength(1));
    // eslint-disable-next-line no-restricted-syntax -- verify that A actually left a persisted hint
    expect(localStorage.getItem(ORDER_AGAIN_HINT_KEY)).toBe("1");

    localStorage.removeItem("token");
    auth.user = null;
    rerender();
    // eslint-disable-next-line no-restricted-syntax -- a signed-out reader already masks the raw hint; assert deletion itself
    expect(localStorage.getItem(ORDER_AGAIN_HINT_KEY)).toBeNull();

    localStorage.setItem("token", "t-b");
    auth.user = { id: "u2" };
    rerender();
    await waitFor(() => expect(apiGet).toHaveBeenCalledTimes(2));
    expect(result.current.reserve).toBe(false);
    expect(result.current.again).toEqual([]);
    answerB({ data: { orders: [order(3, "confirmed")] } });
    await waitFor(() => expect(result.current.active.map((o) => o.id)).toEqual([uuid(3)]));
    expect(result.current.again).toEqual([]);
  });

  it("signed in with last visit's hint → space held until the list arrives", async () => {
    localStorage.setItem(ORDER_AGAIN_HINT_KEY, "1");
    let answer;
    apiGet.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    const { result } = renderHook(() => useHomeOrders(), { wrapper });
    expect(result.current.reserve).toBe(true);
    answer({ data: { orders: [order(2, "handed")] } });
    await waitFor(() => expect(result.current.reserve).toBe(false));
    expect(result.current.again).toHaveLength(1);
  });
});
