/**
 * MEH-4167 — lib/http-client.js keeps the axios shapes the app reads:
 * res.data / res.headers["x-…"], err.response.status / .data, err.code for a
 * timeout, a network failure and a cancel, repeated-key params, JSON and
 * FormData bodies. Driven through a stubbed global fetch.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { createClient, buildURL } from "../lib/http-client.js";

function reply(status, body, headers = {}) {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers });
}

afterEach(() => vi.unstubAllGlobals());

describe("http-client", () => {
  it("joins baseURL and writes arrays as repeated keys, skipping null", () => {
    expect(buildURL("/api", "/producers", { category: [1, 2], q: "חלה", empty: null })).toBe(
      "/api/producers?category=1&category=2&q=%D7%97%D7%9C%D7%94",
    );
    expect(buildURL("/api", "/x?a=1", { b: 2 })).toBe("/api/x?a=1&b=2");
    expect(buildURL("/api", "https://other.example/y")).toBe("https://other.example/y");
  });

  it("places query parameters before URL fragments like axios", () => {
    expect(buildURL("/api", "/x#local", { b: 2 })).toBe("/api/x?b=2");
    expect(buildURL("/api", "/x?a=1#local", { b: 2 })).toBe("/api/x?a=1&b=2");
    expect(buildURL("/api", "/x#local")).toBe("/api/x#local");
  });

  it("returns parsed JSON and lower-case headers", async () => {
    const fetchMock = vi.fn(async () => reply(200, { ok: 1 }, { "X-Total-Count": "7" }));
    vi.stubGlobal("fetch", fetchMock);
    const res = await createClient({ baseURL: "/api" }).get("/producers", { params: { page: 2 } });
    expect(res.data).toEqual({ ok: 1 });
    expect(res.headers["x-total-count"]).toBe("7");
    expect(fetchMock.mock.calls[0][0]).toBe("/api/producers?page=2");
  });

  it("sends a plain object as JSON and FormData without a hand-set Content-Type", async () => {
    const fetchMock = vi.fn(async () => reply(201, ""));
    vi.stubGlobal("fetch", fetchMock);
    const api = createClient({ baseURL: "/api" });
    const res = await api.post("/newsletter", { name: "x" });
    expect(res.data).toBe("");
    const [, init] = fetchMock.mock.calls[0];
    expect(init.body).toBe('{"name":"x"}');
    expect(init.headers.get("Content-Type")).toBe("application/json");

    const fd = new FormData();
    fd.append("f", "v");
    await api.post("/newsletter", fd, { headers: { "Content-Type": "multipart/form-data" } });
    const [, init2] = fetchMock.mock.calls[1];
    expect(init2.body).toBe(fd);
    expect(init2.headers.get("Content-Type")).toBeNull();
  });

  it("rejects a 4xx with err.response holding status and the JSON detail", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => reply(422, { detail: "שגיאה" })));
    const err = await createClient().get("/auth/me").catch((e) => e);
    expect(err.response.status).toBe(422);
    expect(err.response.data.detail).toBe("שגיאה");
    expect(err.isAxiosError).toBe(true);
  });

  it("a network failure has no response and code ERR_NETWORK", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Load failed"); }));
    const err = await createClient().get("/auth/me").catch((e) => e);
    expect(err.response).toBeUndefined();
    expect(err.code).toBe("ERR_NETWORK");
    expect(err.message).toBe("Network Error");
  });

  it("a timeout aborts the request with code ECONNABORTED", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((_url, init) => new Promise((_res, rej) => init.signal.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError"))))),
    );
    const err = await createClient({ timeout: 20 }).get("/producers").catch((e) => e);
    expect(err.code).toBe("ECONNABORTED");
    expect(err.response).toBeUndefined();
  });

  it("the caller's signal cancels with code ERR_CANCELED", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((_url, init) => new Promise((_res, rej) => init.signal.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError"))))),
    );
    const controller = new AbortController();
    const pending = createClient().get("/auth/me", { signal: controller.signal }).catch((e) => e);
    controller.abort();
    const err = await pending;
    expect(err.code).toBe("ERR_CANCELED");
    expect(err.name).toBe("CanceledError");
  });

  it("runs request interceptors last-registered-first and an ejected response interceptor no more", async () => {
    const order = [];
    const api = createClient({ adapter: async (config) => ({ status: 200, data: config.trace, headers: {}, config }) });
    api.interceptors.request.use((c) => { order.push("first"); return { ...c, trace: [...(c.trace || []), "first"] }; });
    api.interceptors.request.use((c) => { order.push("second"); return { ...c, trace: [...(c.trace || []), "second"] }; });
    const seen = vi.fn((r) => r);
    const id = api.interceptors.response.use(seen);
    expect((await api.get("/auth/me")).data).toEqual(["second", "first"]);
    api.interceptors.response.eject(id);
    await api.get("/auth/me");
    expect(seen).toHaveBeenCalledTimes(1);
    expect(order).toEqual(["second", "first", "second", "first"]);
  });

  it("a request interceptor that rejects reaches the response rejected handler", async () => {
    const adapter = vi.fn();
    const api = createClient({ adapter });
    api.interceptors.request.use(() => Promise.reject(Object.assign(new Error("too big"), { code: "X" })));
    const onRejected = vi.fn((err) => Promise.reject(err));
    api.interceptors.response.use((r) => r, onRejected);
    const err = await api.get("/auth/me").catch((e) => e);
    expect(err.code).toBe("X");
    expect(onRejected).toHaveBeenCalledTimes(1);
    expect(adapter).not.toHaveBeenCalled();
  });
});
