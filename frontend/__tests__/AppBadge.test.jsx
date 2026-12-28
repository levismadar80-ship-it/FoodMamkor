import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { loadSettings, pendingCount } = vi.hoisted(() => ({ loadSettings: vi.fn(), pendingCount: vi.fn() }));
vi.mock("@/lib/product-orders", () => ({
  ORDERS_CHANGED_EVENT: "product-orders-changed",
  loadSettings,
  pendingCount,
}));

import { setPushOffHere, showWaitingOnIcon } from "@/lib/app-badge";
import { forgetPersonalStorage } from "@/lib/browser-storage";
import { useOrdersTab } from "@/lib/use-orders-tab";

let setAppBadge;
let clearAppBadge;

beforeEach(() => {
  setAppBadge = vi.fn().mockResolvedValue(undefined);
  clearAppBadge = vi.fn().mockResolvedValue(undefined);
  Object.assign(navigator, { setAppBadge, clearAppBadge });
  globalThis.Notification = /** @type {any} */ ({ permission: "granted" });
  localStorage.clear();
  loadSettings.mockReset().mockResolvedValue({});
  pendingCount.mockReset().mockResolvedValue(2);
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete navigator.setAppBadge;
  delete navigator.clearAppBadge;
  delete globalThis.Notification;
});

/** Waits until the last read has been handled, so "nothing was written" is a fact and not "not yet". */
async function readHandled() {
  await act(async () => {
    await pendingCount.mock.results.at(-1)?.value.catch(() => {});
  });
}

describe("the number on the app icon, from the open site", () => {
  it("shows the count, and takes it off at zero", () => {
    showWaitingOnIcon(4);
    expect(setAppBadge).toHaveBeenCalledWith(4);
    showWaitingOnIcon(0);
    expect(clearAppBadge).toHaveBeenCalledTimes(1);
    expect(setAppBadge).toHaveBeenCalledTimes(1);
  });

  it("is silent where the browser has no badge, refuses it or throws", async () => {
    setAppBadge.mockRejectedValue(new DOMException("no", "NotAllowedError"));
    expect(() => showWaitingOnIcon(1)).not.toThrow();
    setAppBadge.mockImplementation(() => {
      throw new Error("boom");
    });
    expect(() => showWaitingOnIcon(1)).not.toThrow();
    delete navigator.setAppBadge;
    delete navigator.clearAppBadge;
    expect(() => showWaitingOnIcon(1)).not.toThrow();
    expect(() => showWaitingOnIcon(0)).not.toThrow();
  });

  it("comes off when she signs out or deletes the account, on a page that never loaded the dashboard", () => {
    // Both call forgetPersonalStorage (lib/auth-context.js).
    forgetPersonalStorage();
    expect(clearAppBadge).toHaveBeenCalledTimes(1);
  });

  it("stays when another tab only follows a sign-out: whoever signed in since has her own number", () => {
    forgetPersonalStorage({ thisTabOnly: true });
    expect(clearAppBadge).not.toHaveBeenCalled();
  });

  it("is not written on a device that never allowed notifications: no push would correct it", () => {
    globalThis.Notification = /** @type {any} */ ({ permission: "default" });
    showWaitingOnIcon(2);
    expect(setAppBadge).not.toHaveBeenCalled();
    showWaitingOnIcon(0);
    expect(clearAppBadge).toHaveBeenCalledTimes(1);
  });
});

describe("the dashboard keeps the number true", () => {
  const options = { enabled: true, refreshKey: "/producer/dashboard" };

  it("writes the real count after the read, and not before it", async () => {
    let answer;
    pendingCount.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    renderHook(() => useOrdersTab(options));
    await waitFor(() => expect(pendingCount).toHaveBeenCalled());
    expect(clearAppBadge).not.toHaveBeenCalled();
    await act(async () => answer(2));
    expect(setAppBadge).toHaveBeenCalledWith(2);
  });

  it("does not bring the number back after she turned the notification off here, until she turns it on", async () => {
    setPushOffHere(true);
    const { rerender } = renderHook((props) => useOrdersTab(props), { initialProps: options });
    await waitFor(() => expect(pendingCount).toHaveBeenCalledTimes(1));
    rerender({ ...options, refreshKey: "/producer/dashboard/tools" });
    await waitFor(() => expect(pendingCount).toHaveBeenCalledTimes(2));
    await readHandled();
    expect(setAppBadge).not.toHaveBeenCalled();
    setPushOffHere(false);
    rerender({ ...options, refreshKey: "/producer/dashboard/orders" });
    await waitFor(() => expect(setAppBadge).toHaveBeenCalledWith(2));
  });

  it("leaves the number alone when the read fails", async () => {
    pendingCount.mockRejectedValue(new Error("offline"));
    renderHook(() => useOrdersTab(options));
    await waitFor(() => expect(pendingCount).toHaveBeenCalled());
    await readHandled();
    expect(setAppBadge).not.toHaveBeenCalled();
    expect(clearAppBadge).not.toHaveBeenCalled();
  });

  it("takes the number off when the server says she may not see the orders any more", async () => {
    // Removed from the staff while the app was open: no push will correct it.
    pendingCount.mockRejectedValue({ response: { status: 403 } });
    renderHook(() => useOrdersTab({ ...options, staff: true }));
    await waitFor(() => expect(clearAppBadge).toHaveBeenCalledTimes(1));
    expect(setAppBadge).not.toHaveBeenCalled();
  });

  it("does nothing for an account that takes no orders", async () => {
    renderHook(() => useOrdersTab({ ...options, enabled: false }));
    await readHandled();
    expect(pendingCount).not.toHaveBeenCalled();
    expect(clearAppBadge).not.toHaveBeenCalled();
  });

  it("writes it again when she comes back to the app, even if the count did not change", async () => {
    // A push raised the icon to 3 while the app was in the background, and the
    // order was answered on the computer: the screen still says 2, the icon not.
    renderHook(() => useOrdersTab(options));
    await waitFor(() => expect(setAppBadge).toHaveBeenCalledTimes(1));
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() => expect(setAppBadge).toHaveBeenCalledTimes(2));
    expect(setAppBadge).toHaveBeenLastCalledWith(2);
  });
});

/** Loads public/sw.js fresh, with a worker's `self`, and hands it one push. */
async function pushTo(payload, nav) {
  const handlers = {};
  const showNotification = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("self", {
    addEventListener: (name, fn) => (handlers[name] = fn),
    registration: { showNotification },
    navigator: nav,
  });
  vi.resetModules();
  await import("../public/sw.js");
  let waited;
  handlers.push({ data: { json: () => payload, text: () => "" }, waitUntil: (p) => (waited = p) });
  await waited;
  return showNotification;
}

describe("the service worker, with the site closed", () => {
  const order = { title: "הזמנה חדשה", body: "דנה · 2 פריטים", url: "/he/producer/dashboard/orders" };

  it("puts the count of an order push on the icon, next to the notification", async () => {
    const shown = await pushTo({ ...order, app_badge: 3 }, { setAppBadge, clearAppBadge });
    expect(setAppBadge).toHaveBeenCalledWith(3);
    expect(shown).toHaveBeenCalledTimes(1);
  });

  it("takes the number off when nothing waits", async () => {
    await pushTo({ ...order, app_badge: 0 }, { setAppBadge, clearAppBadge });
    expect(clearAppBadge).toHaveBeenCalledTimes(1);
    expect(setAppBadge).not.toHaveBeenCalled();
  });

  it.each([undefined, null, "3", -1, 1.5])("leaves the number alone for app_badge %s", async (app_badge) => {
    const shown = await pushTo({ ...order, app_badge }, { setAppBadge, clearAppBadge });
    expect(setAppBadge).not.toHaveBeenCalled();
    expect(clearAppBadge).not.toHaveBeenCalled();
    expect(shown).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["has no badge", {}],
    ["refuses it", { setAppBadge: () => Promise.reject(new Error("no")) }],
    ["throws", { setAppBadge: () => { throw new Error("no"); } }],
  ])("still shows the notification where the browser %s", async (_name, nav) => {
    const shown = await pushTo({ ...order, app_badge: 3 }, nav);
    expect(shown).toHaveBeenCalledTimes(1);
  });
});
