/**
 * MEH-4467 — getDeviceFix is the one place that asks the device for its
 * location. Five screens used to call navigator.geolocation with their own
 * checks; these cases hold what each of them relied on.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { getDeviceFix } from "@/lib/locate-city";
import { STORAGE_KEY } from "@/lib/user-location";

/** @param {(ok: Function, fail: Function, opts: any) => void} impl */
function stubGeo(impl) {
  const getCurrentPosition = vi.fn(impl);
  Object.defineProperty(navigator, "geolocation", { value: { getCurrentPosition }, configurable: true });
  return getCurrentPosition;
}

describe("getDeviceFix", () => {
  const storedValues = new Map();
  beforeEach(() => {
    storedValues.clear();
    vi.stubGlobal("localStorage", {
      getItem: (key) => storedValues.get(key) ?? null,
      setItem: (key, value) => storedValues.set(key, String(value)),
      removeItem: (key) => storedValues.delete(key),
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    // @ts-ignore jsdom has none by default
    delete navigator.geolocation;
  });

  it("resolves the raw point, keeps the rounded fix, and passes the options through", async () => {
    const call = stubGeo((ok) => ok({ coords: { latitude: 32.18456, longitude: 34.87123 } }));
    const fix = await getDeviceFix({ timeout: 8000, enableHighAccuracy: true });
    expect(fix).toEqual({ lat: 32.18456, lng: 34.87123 });
    expect(call.mock.calls[0][2]).toEqual({ timeout: 8000, enableHighAccuracy: true });
    const stored = JSON.parse((storedValues.get(STORAGE_KEY) ?? null) || "null");
    expect([stored?.lat, stored?.lng]).toEqual([32.18, 34.87]);
  });

  it.each([
    [1, "denied"],
    [2, "unavailable"],
    [3, "timeout"],
    [99, "unknown"],
    [undefined, "unknown"],
  ])("maps error code %s to %s and stores nothing", async (code, name) => {
    stubGeo((_ok, fail) => fail({ code, message: "English text never shown" }));
    expect(await getDeviceFix()).toEqual({ error: name });
    expect((storedValues.get(STORAGE_KEY) ?? null)).toBeNull();
  });

  it("calls a fix with no numbers invalid", async () => {
    stubGeo((ok) => ok({ coords: { latitude: NaN, longitude: 34 } }));
    expect(await getDeviceFix()).toEqual({ error: "invalid" });
  });

  it("says unsupported when the browser has no geolocation", async () => {
    expect(await getDeviceFix()).toEqual({ error: "unsupported" });
  });

  it("does not store the fix when the caller says it is gone (unmounted screen)", async () => {
    stubGeo((ok) => ok({ coords: { latitude: 32.1, longitude: 34.8 } }));
    const fix = await getDeviceFix(undefined, { shouldKeep: () => false });
    expect(fix).toEqual({ lat: 32.1, lng: 34.8 });
    expect((storedValues.get(STORAGE_KEY) ?? null)).toBeNull();
  });
});
