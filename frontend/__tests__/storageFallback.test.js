import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { installStorageFallback } from "@/lib/storage-fallback";

const NAMES = ["localStorage", "sessionStorage"];

/** A window whose two storages answer as `get` says. */
const windowWith = (get) =>
  Object.defineProperties({}, Object.fromEntries(NAMES.map((name) => [name, { configurable: true, get }])));

const REFUSALS = [
  ["Chrome with site data blocked throws on the read", () => { throw new DOMException("denied", "SecurityError"); }],
  ["an Android WebView with storage off answers null", () => null],
];

describe("storage-fallback", () => {
  describe.each(REFUSALS)("%s", (_label, get) => {
    it.each(NAMES)("%s keeps, lists and forgets like the real one", (name) => {
      const win = windowWith(get);
      installStorageFallback(win);
      const store = win[name];
      expect(store.getItem("token")).toBeNull();
      store.setItem("token", 1);
      store.setItem("theme", "dark");
      expect(store.getItem("token")).toBe("1");
      expect([store.length, store.key(0), store.key(5)]).toEqual([2, "token", null]);
      store.removeItem("token");
      expect(store.getItem("token")).toBeNull();
      store.clear();
      expect(store.length).toBe(0);
    });

    it("keeps the two apart", () => {
      const win = windowWith(get);
      installStorageFallback(win);
      win.localStorage.setItem("a", "x");
      // eslint-disable-next-line no-restricted-syntax -- a test of the storage itself; nothing is drawn
      expect(win.sessionStorage.getItem("a")).toBeNull();
    });
  });

  it("leaves a working storage alone", () => {
    const real = { getItem: () => "kept" };
    const win = windowWith(() => real);
    installStorageFallback(win);
    expect(win.localStorage).toBe(real);
  });

  it("does not throw where the property cannot be replaced", () => {
    const win = Object.defineProperty({}, "localStorage", { get: () => null });
    Object.freeze(win);
    expect(() => installStorageFallback(win)).not.toThrow();
  });

  // The order is the fix: a module above it that reads storage would throw first.
  // Only Zod's setting is above it (ZodJitless.test.js), and Zod reads none.
  it("loads before every module of the browser entry that could read storage", () => {
    const entry = readFileSync("instrumentation-client.js", "utf8");
    const imports = [...entry.matchAll(/^import .*$/gm)].map(([line]) => line);
    expect(imports.slice(0, 2)).toEqual(['import "./lib/zod-csp";', 'import "./lib/storage-fallback";']);
  });
});

describe("the sign-in check on a browser that blocks storage", () => {
  const real = NAMES.map((name) => [name, Object.getOwnPropertyDescriptor(window, name)]);
  afterEach(() => {
    for (const [name, d] of real) d ? Object.defineProperty(window, name, d) : delete window[name];
    vi.resetModules();
  });

  it("reads no session instead of throwing", async () => {
    for (const name of NAMES) Object.defineProperty(window, name, { configurable: true, get: REFUSALS[0][1] });
    // eslint-disable-next-line no-restricted-syntax -- a test of the storage itself; nothing is drawn
    expect(() => window.localStorage.getItem("token")).toThrow(); // the control
    vi.resetModules();
    await import("@/lib/storage-fallback");
    // eslint-disable-next-line no-restricted-syntax -- a test of the storage itself; nothing is drawn
    expect(window.localStorage.getItem("token")).toBeNull();
  });
});
