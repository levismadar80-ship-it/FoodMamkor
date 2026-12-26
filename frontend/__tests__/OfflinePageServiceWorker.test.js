/**
 * MEH-4793: public/sw.js, run for real with a fake worker scope.
 * A page load with no network gets the offline page in the page's language;
 * with a network nothing comes from the cache; nothing but page loads is
 * touched; push still installs when the offline pages can't be fetched.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, afterEach } from "vitest";

const PUBLIC = path.join(__dirname, "..", "public");
const ORIGIN = "https://mehamakor.co.il";

async function worker({ fetch = vi.fn(), addAll = vi.fn(async () => {}), names = [] } = {}) {
  const handlers = {};
  const deleted = [];
  const caches = {
    open: async () => ({ addAll }),
    keys: async () => names,
    delete: async (n) => { deleted.push(n); },
    match: async (key) => ({ cached: key }),
  };
  class Request { constructor(url, init) { this.url = url; this.init = init; } }
  const self = {
    skipWaiting: vi.fn(),
    addEventListener: (name, fn) => { handlers[name] = fn; },
    registration: { navigationPreload: { enable: vi.fn(async () => {}) } },
    location: { origin: ORIGIN },
  };
  for (const [name, value] of Object.entries({ self, caches, fetch, Request })) vi.stubGlobal(name, value);
  vi.resetModules();
  await import("../public/sw.js");
  return { handlers, deleted, addAll, fetch, self };
}

function navigate(handlers, pathname, { mode = "navigate", method = "GET", preload } = {}) {
  let answer;
  handlers.fetch({
    request: { url: ORIGIN + pathname, mode, method },
    preloadResponse: preload ?? Promise.resolve(undefined),
    respondWith: (p) => { answer = p; },
  });
  return answer;
}
const offline = () => vi.fn(async () => { throw new TypeError("Failed to fetch"); });

describe("sw.js offline page", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it.each([
    ["/", "/offline.html"],
    ["/map", "/offline.html"],
    ["/energy-farm", "/offline.html"],
    ["/en", "/offline-en.html"],
    ["/en/map", "/offline-en.html"],
  ])("with no network, %s gets %s", async (pathname, page) => {
    const { handlers } = await worker({ fetch: offline() });
    expect(await navigate(handlers, pathname)).toEqual({ cached: page });
  });

  it("a failed preload also gets the offline page", async () => {
    const { handlers } = await worker({ fetch: offline() });
    const preload = Promise.reject(new TypeError("Failed to fetch"));
    expect(await navigate(handlers, "/map", { preload })).toEqual({ cached: "/offline.html" });
  });

  it("with a network the page comes from the network, an error page included", async () => {
    const { handlers } = await worker({ fetch: vi.fn(async () => ({ status: 500 })) });
    expect(await navigate(handlers, "/map")).toEqual({ status: 500 });
  });

  it("a page the browser already started loading is used, not fetched twice", async () => {
    const { handlers, fetch } = await worker();
    expect(await navigate(handlers, "/map", { preload: Promise.resolve({ status: 200 }) })).toEqual({ status: 200 });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("API calls, images and form posts are left to the browser", async () => {
    const { handlers, fetch } = await worker();
    expect(navigate(handlers, "/api/producers", { mode: "cors" })).toBeUndefined();
    expect(navigate(handlers, "/logo.png", { mode: "no-cors" })).toBeUndefined();
    expect(navigate(handlers, "/login", { method: "POST" })).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("install fetches both pages, which exist, and survives a failed fetch", async () => {
    const addAll = vi.fn(async () => { throw new TypeError("Failed to fetch"); });
    const { handlers } = await worker({ addAll });
    let done;
    handlers.install({ waitUntil: (p) => { done = p; } });
    await expect(done).resolves.toBeUndefined();
    const urls = addAll.mock.calls[0][0].map((r) => r.url);
    expect(urls).toEqual(["/offline.html", "/offline-en.html"]);
    expect(urls.filter((u) => !fs.existsSync(path.join(PUBLIC, u)))).toEqual([]);
  });

  it("activate drops old offline caches only and turns page preload on", async () => {
    const { handlers, deleted, self } = await worker({ names: ["offline-v0", "offline-v2", "other"] });
    let done;
    handlers.activate({ waitUntil: (p) => { done = p; } });
    await done;
    expect(deleted).toEqual(["offline-v0"]);
    expect(self.registration.navigationPreload.enable).toHaveBeenCalled();
  });
});
