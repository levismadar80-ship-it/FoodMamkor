/**
 * MEH-2767 — the unfiltered catalog home and /producers count chip gates on.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";

const get = vi.fn();
vi.mock("@/lib/api", () => ({ default: { get: (...a) => get(...a) } }));

import { useCatalogSnapshot, resetCatalogSnapshotCache, fetchCatalogSnapshot } from "@/lib/use-catalog-snapshot";

const ROW = { id: "11111111-1111-1111-1111-111111111111", name: "עסק", slug: "a" };

beforeEach(() => {
  get.mockReset();
  resetCatalogSnapshotCache();
});

describe("useCatalogSnapshot", () => {
  // MEH-4088: home already read this catalog on the server for its first paint.
  it("a complete server seed is the snapshot — no GET /producers from the browser", async () => {
    const { result } = renderHook(() => useCatalogSnapshot({ catalog: [ROW], complete: true }));
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.catalog).toHaveLength(1);
    expect(result.current.complete).toBe(true);
    expect(get).not.toHaveBeenCalled();
  });

  it("a seed the server did not call complete, or one that does not parse, is ignored — the browser asks", async () => {
    get.mockResolvedValue({ data: [ROW] });
    const partial = renderHook(() => useCatalogSnapshot({ catalog: [ROW], complete: false }));
    await waitFor(() => expect(partial.result.current.status).toBe("ready"));
    expect(get).toHaveBeenCalledTimes(1);
    resetCatalogSnapshotCache();
    const broken = renderHook(() => useCatalogSnapshot({ catalog: [{ id: 1 }], complete: true }));
    await waitFor(() => expect(broken.result.current.status).toBe("ready"));
    expect(get).toHaveBeenCalledTimes(2);
  });

  // A filtered home URL (?verified=1) fetches its feed in the browser; the
  // server's default read is not this load's, so it is not the snapshot.
  it("a seed whose when() says no is not taken — the browser asks", async () => {
    get.mockResolvedValue({ data: [ROW] });
    const { result } = renderHook(() =>
      useCatalogSnapshot({ catalog: [ROW], complete: true, when: () => false }),
    );
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(get).toHaveBeenCalledTimes(1);
  });

  // Back to home after the TTL shows the old server props again; they must not
  // buy an old list a fresh 5 minutes — the browser asks.
  it("a seed offered again after the TTL is not taken — the browser fetches", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    const seed = { catalog: [ROW], complete: true };
    const first = renderHook(() => useCatalogSnapshot(seed));
    await waitFor(() => expect(first.result.current.status).toBe("ready"));
    expect(get).not.toHaveBeenCalled();
    first.unmount();
    now.mockReturnValue(1_000_000 + 6 * 60 * 1000);
    get.mockResolvedValue({ data: [ROW, { ...ROW, id: "22222222-2222-2222-2222-222222222222", slug: "b" }] });
    const again = renderHook(() => useCatalogSnapshot(seed));
    await waitFor(() => expect(again.result.current.catalog).toHaveLength(2));
    expect(get).toHaveBeenCalledTimes(1);
    now.mockRestore();
  });

  // MEH-3080: past home's page budget the server sends counts, not the catalog.
  // The full list is asked for only once a reader needs it (the filter sheet).
  it("defer: no GET /producers while deferred; asks once it turns false", async () => {
    get.mockResolvedValue({ data: [ROW] });
    const { result, rerender } = renderHook(({ defer }) => useCatalogSnapshot(null, { defer }), {
      initialProps: { defer: true },
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(get).not.toHaveBeenCalled();
    expect(result.current.status).toBe("pending");
    rerender({ defer: false });
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("defer: a catalog another reader asks for later (fetchCatalogSnapshot) is taken, with no second request", async () => {
    get.mockResolvedValue({ data: [ROW] });
    const { result } = renderHook(() => useCatalogSnapshot(null, { defer: true }));
    await new Promise((r) => setTimeout(r, 20));
    expect(get).not.toHaveBeenCalled();
    await act(async () => {
      await fetchCatalogSnapshot();
    });
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.catalog).toHaveLength(1);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("defer: a seed (the whole catalog) is still taken, with no request", async () => {
    const { result } = renderHook(() =>
      useCatalogSnapshot({ catalog: [ROW], complete: true }, { defer: true }),
    );
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(get).not.toHaveBeenCalled();
  });

  it("starts pending, then ready with the payload of ONE unfiltered GET /producers", async () => {
    get.mockResolvedValue({ data: [ROW] });
    const { result } = renderHook(() => useCatalogSnapshot());
    expect(result.current.status).toBe("pending");
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.catalog).toHaveLength(1);
    expect(get).toHaveBeenCalledWith("/producers");
    expect(get.mock.calls[0]).toHaveLength(1); // no params — unfiltered
  });

  it("reads completeness off X-Total-Count", async () => {
    get.mockResolvedValue({ data: [ROW], headers: { "x-total-count": "250" } });
    const { result } = renderHook(() => useCatalogSnapshot());
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.complete).toBe(false);
    resetCatalogSnapshotCache();
    get.mockResolvedValue({ data: [ROW], headers: { "x-total-count": "1" } });
    const again = renderHook(() => useCatalogSnapshot());
    await waitFor(() => expect(again.result.current.status).toBe("ready"));
    expect(again.result.current.complete).toBe(true);
  });

  it("shares one request between mounts", async () => {
    get.mockResolvedValue({ data: [ROW] });
    const a = renderHook(() => useCatalogSnapshot());
    const b = renderHook(() => useCatalogSnapshot());
    await waitFor(() => expect(a.result.current.status).toBe("ready"));
    await waitFor(() => expect(b.result.current.status).toBe("ready"));
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("a network failure reads as failed (gate nothing) and is NOT cached", async () => {
    get.mockRejectedValueOnce(new Error("down"));
    const first = renderHook(() => useCatalogSnapshot());
    await waitFor(() => expect(first.result.current.status).toBe("failed"));
    get.mockResolvedValue({ data: [ROW] });
    const second = renderHook(() => useCatalogSnapshot());
    await waitFor(() => expect(second.result.current.status).toBe("ready"));
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("a malformed payload reads as failed, not as an empty catalog", async () => {
    get.mockResolvedValue({ data: { not: "a list" } });
    const { result } = renderHook(() => useCatalogSnapshot());
    await waitFor(() => expect(result.current.status).toBe("failed"));
    expect(result.current.catalog).toBeNull();
  });
});
