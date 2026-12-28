import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import { useAdminList } from "@/lib/use-admin-list";
import { FreshSwr } from "./helpers/fresh-swr";

// MEH-4467: the shared read behind the admin list screens.

const apiMock = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: apiMock }));
const authRef = vi.hoisted(() => ({ current: { user: { id: "admin-1", role: "admin" }, loading: false } }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => authRef.current }));

describe("useAdminList", () => {
  beforeEach(() => {
    apiMock.get.mockReset();
    authRef.current = { user: { id: "admin-1", role: "admin" }, loading: false };
  });

  it("loading until the first answer, then the rows", async () => {
    apiMock.get.mockResolvedValue({ data: [{ id: 1 }, { id: 2 }] });
    const { result } = renderHook(() => useAdminList("/admin/recipes", { params: { status: "pending" } }), { wrapper: FreshSwr });
    expect(result.current.loading).toBe(true);
    expect(result.current.rows).toEqual([]);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.rows).toHaveLength(2);
    expect(apiMock.get).toHaveBeenCalledWith("/admin/recipes", { params: { status: "pending" } });
  });

  it("a failed read is an error, not an empty list that finished loading", async () => {
    apiMock.get.mockRejectedValue(new Error("500"));
    const { result } = renderHook(() => useAdminList("/admin/reports"), { wrapper: FreshSwr });
    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.loading).toBe(false);
    expect(result.current.rows).toEqual([]);
  });

  it("sends nothing while auth is loading", async () => {
    authRef.current = { user: null, loading: true };
    const { result } = renderHook(() => useAdminList("/admin/users"), { wrapper: FreshSwr });
    await new Promise((r) => setTimeout(r, 20));
    expect(apiMock.get).not.toHaveBeenCalled();
    expect(result.current.loading).toBe(true);
  });

  it("reload keeps the rows on screen and reads again", async () => {
    apiMock.get.mockResolvedValueOnce({ data: [{ id: 1 }] }).mockResolvedValueOnce({ data: [{ id: 1 }, { id: 2 }] });
    const { result } = renderHook(() => useAdminList("/admin/kashrut"), { wrapper: FreshSwr });
    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    act(() => { result.current.reload(); });
    expect(result.current.loading).toBe(false);
    expect(result.current.rows).toHaveLength(1);
    await waitFor(() => expect(result.current.rows).toHaveLength(2));
    expect(apiMock.get).toHaveBeenCalledTimes(2);
  });

  it("update changes the cached rows without another read", async () => {
    apiMock.get.mockResolvedValue({ data: [{ id: 1, name: "a" }] });
    const { result } = renderHook(() => useAdminList("/admin/outreach"), { wrapper: FreshSwr });
    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    await act(async () => { await result.current.update((rows) => rows.map((r) => ({ ...r, name: "b" }))); });
    expect(result.current.rows[0].name).toBe("b");
    expect(apiMock.get).toHaveBeenCalledTimes(1);
  });
});

describe("useAdminList — keys and reloads", () => {
  beforeEach(() => {
    apiMock.get.mockReset();
    authRef.current = { user: { id: "admin-1", role: "admin" }, loading: false };
  });

  it("a new filter is a new key: loading again, unless the screen keeps the previous rows", async () => {
    apiMock.get.mockImplementation((_path, cfg) =>
      new Promise((res) => setTimeout(() => res({ data: [{ id: cfg?.params?.status ?? "all" }] }), 10)));
    const plain = renderHook(({ status }) => useAdminList("/admin/recipes", { params: { status } }), {
      wrapper: FreshSwr, initialProps: { status: "pending" },
    });
    await waitFor(() => expect(plain.result.current.rows).toEqual([{ id: "pending" }]));
    plain.rerender({ status: "approved" });
    expect(plain.result.current.loading).toBe(true);
    await waitFor(() => expect(plain.result.current.rows).toEqual([{ id: "approved" }]));

    const kept = renderHook(({ status }) => useAdminList("/admin/users", { params: { status }, keepPreviousData: true }), {
      wrapper: FreshSwr, initialProps: { status: "a" },
    });
    await waitFor(() => expect(kept.result.current.rows).toEqual([{ id: "a" }]));
    kept.rerender({ status: "b" });
    // The old rows stay, marked as reloading (the users table dims them).
    expect(kept.result.current.loading).toBe(false);
    expect(kept.result.current.validating).toBe(true);
    expect(kept.result.current.rows).toEqual([{ id: "a" }]);
    await waitFor(() => expect(kept.result.current.rows).toEqual([{ id: "b" }]));
    expect(kept.result.current.validating).toBe(false);
  });

  it("reload after a write reads the shown list again and drops the other cached filters of the path", async () => {
    let version = 1;
    apiMock.get.mockImplementation((_path, cfg) => Promise.resolve({ data: [{ id: `${cfg?.params?.status}-v${version}` }] }));
    const { result, rerender } = renderHook(({ status }) => useAdminList("/admin/recipes", { params: { status } }), {
      wrapper: FreshSwr, initialProps: { status: "pending" },
    });
    await waitFor(() => expect(result.current.rows).toEqual([{ id: "pending-v1" }]));
    rerender({ status: "approved" });
    await waitFor(() => expect(result.current.rows).toEqual([{ id: "approved-v1" }]));
    rerender({ status: "pending" });
    await waitFor(() => expect(result.current.rows).toEqual([{ id: "pending-v1" }]));
    version = 2;
    await act(async () => { await result.current.reload(); });
    expect(result.current.rows).toEqual([{ id: "pending-v2" }]);
    rerender({ status: "approved" });
    // The other tab's pre-write rows were dropped: it loads again.
    expect(result.current.rows).toEqual([]);
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.rows).toEqual([{ id: "approved-v2" }]));
  });

  it("passes SWR options through (onError for a screen that toasts)", async () => {
    apiMock.get.mockRejectedValue(new Error("500"));
    const onError = vi.fn();
    renderHook(() => useAdminList("/admin/kashrut", { onError }), { wrapper: FreshSwr });
    await waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
  });
});
