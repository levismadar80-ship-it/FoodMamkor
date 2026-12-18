/**
 * MEH-4650 — «התראה על הזמנה חדשה, גם כשהאתר סגור» on the owner's orders page.
 *
 * States: supported + off → on (permission, subscribe, POST); on at load (GET
 * says subscribed) → off (DELETE, the browser keeps its subscription, which
 * the favorite alerts share); no PushManager → the iPhone line, switch
 * disabled; permission refused → the line, nothing posted; a failed POST →
 * the error line, switch still off.
 */
import { createHash, webcrypto } from "node:crypto";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn() }));
const pushMock = vi.hoisted(() => ({ requestPushPermission: vi.fn(), subscribeToPush: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: apiMock }));
vi.mock("@/lib/push", () => pushMock);

import OrdersPushRow from "@/components/dashboard/orders/OrdersPushRow";

const MSG = he.dashboard.producer.orders;
const URL = "/producers/me/push-subscription";
// base64url lengths of a P-256 key (65 bytes) and an auth secret (16 bytes).
const P256DH_CHARS = 86;
const AUTH_CHARS = 22;
const SUB = {
  endpoint: "https://fcm.googleapis.com/fcm/send/abc",
  expirationTime: null,
  keys: { p256dh: "B" + "a".repeat(P256DH_CHARS), auth: "c".repeat(AUTH_CHARS) },
};

function browser({ supported = true, permission = "granted", subscribed = null } = {}) {
  const unsubscribe = vi.fn();
  const live = subscribed ? { endpoint: subscribed, unsubscribe } : null;
  if (supported) {
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { getRegistration: vi.fn(async () => ({ pushManager: { getSubscription: async () => live } })) },
    });
    globalThis.PushManager = function PushManager() {};
    globalThis.Notification = /** @type {any} */ ({ permission });
  }
  return { unsubscribe };
}

const intl = (ui) => (
  <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem" onError={() => {}}>
    {ui}
  </NextIntlClientProvider>
);
const theSwitch = () => screen.getByTestId("orders-push-switch");

beforeEach(() => {
  vi.stubGlobal("crypto", webcrypto);
  apiMock.get.mockReset().mockResolvedValue({ data: { subscribed: false } });
  apiMock.post.mockReset().mockResolvedValue({ data: { subscribed: true } });
  apiMock.delete.mockReset().mockResolvedValue({});
  pushMock.requestPushPermission.mockReset().mockResolvedValue(true);
  pushMock.subscribeToPush.mockReset().mockResolvedValue(SUB);
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete navigator.serviceWorker;
  delete globalThis.PushManager;
  delete globalThis.Notification;
});

describe("OrdersPushRow", () => {
  it("turning it on asks permission, subscribes and saves the subscription", async () => {
    browser({ permission: "default" });
    render(intl(<OrdersPushRow />));
    expect(screen.getByText(MSG.push_toggle)).toBeTruthy();
    expect(theSwitch().getAttribute("aria-checked")).toBe("false");
    fireEvent.click(theSwitch());
    await waitFor(() => expect(theSwitch().getAttribute("aria-checked")).toBe("true"));
    expect(pushMock.requestPushPermission).toHaveBeenCalledTimes(1);
    expect(apiMock.post).toHaveBeenCalledWith(URL, SUB);
    expect(screen.queryByTestId("orders-push-unavailable")).toBeNull();
  });

  it("starts on when the server has this browser, and off removes only the server row", async () => {
    const { unsubscribe } = browser({ subscribed: SUB.endpoint });
    apiMock.get.mockResolvedValue({ data: { subscribed: true } });
    render(intl(<OrdersPushRow />));
    await waitFor(() => expect(theSwitch().getAttribute("aria-checked")).toBe("true"));
    const fingerprint = `sha256:${createHash("sha256").update(SUB.endpoint).digest("hex")}`;
    expect(apiMock.get).toHaveBeenCalledWith(URL, { params: { endpoint: fingerprint } });
    expect(JSON.stringify(apiMock.get.mock.calls)).not.toContain(SUB.endpoint);
    fireEvent.click(theSwitch());
    await waitFor(() => expect(theSwitch().getAttribute("aria-checked")).toBe("false"));
    expect(apiMock.delete).toHaveBeenCalledWith(URL, { data: { endpoint: SUB.endpoint } });
    expect(unsubscribe).not.toHaveBeenCalled();
  });

  it("does not fall back to putting the endpoint in a query if hashing fails", async () => {
    const digest = vi.fn().mockRejectedValue(new Error("no digest"));
    vi.stubGlobal("crypto", { subtle: { digest } });
    browser({ subscribed: SUB.endpoint });
    render(intl(<OrdersPushRow />));
    await waitFor(() => expect(digest).toHaveBeenCalledTimes(1));
    expect(apiMock.get).not.toHaveBeenCalled();
  });

  it("a browser with no PushManager shows the line and cannot be switched on", () => {
    browser({ supported: false });
    render(intl(<OrdersPushRow />));
    expect(screen.getByTestId("orders-push-unavailable").textContent).toBe(MSG.push_unavailable);
    expect(theSwitch().hasAttribute("disabled")).toBe(true);
    expect(apiMock.get).not.toHaveBeenCalled();
  });

  it("a refused permission shows the line and saves nothing", async () => {
    browser({ permission: "default" });
    pushMock.requestPushPermission.mockResolvedValue(false);
    render(intl(<OrdersPushRow />));
    fireEvent.click(theSwitch());
    const line = await screen.findByTestId("orders-push-unavailable");
    expect(line.textContent).toBe(MSG.push_unavailable);
    expect(apiMock.post).not.toHaveBeenCalled();
    expect(theSwitch().getAttribute("aria-checked")).toBe("false");
  });

  it("a failed save says so and leaves the switch off", async () => {
    browser({ permission: "default" });
    apiMock.post.mockRejectedValue(new Error("500"));
    render(intl(<OrdersPushRow />));
    fireEvent.click(theSwitch());
    expect(await screen.findByText(MSG.push_save_error)).toBeTruthy();
    expect(theSwitch().getAttribute("aria-checked")).toBe("false");
  });
});
