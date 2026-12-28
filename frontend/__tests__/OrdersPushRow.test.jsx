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
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn() }));
const pushMock = vi.hoisted(() => ({ requestPushPermission: vi.fn(), subscribeToPush: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: apiMock }));
vi.mock("@/lib/push", async (original) => ({ ...(await original()), ...pushMock }));

import OrdersPushRow from "@/components/dashboard/orders/OrdersPushRow";
import { showWaitingOnIcon } from "@/lib/app-badge";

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
    const ready = await screen.findByTestId("orders-push-switch");
    expect(ready.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(ready);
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
    // Her own «off» also drops the note that would turn it on at a sign-in.
    localStorage.setItem("mehamakor.order_push_back", "u1");
    fireEvent.click(theSwitch());
    await waitFor(() => expect(theSwitch().getAttribute("aria-checked")).toBe("false"));
    expect(apiMock.delete).toHaveBeenCalledWith(URL, { data: { endpoint: SUB.endpoint } });
    expect(unsubscribe).not.toHaveBeenCalled();
    // eslint-disable-next-line no-restricted-syntax -- the test reads storage
    expect(localStorage.getItem("mehamakor.order_push_back")).toBeNull();
  });

  it("turning it off takes the number off the app icon: no push will update it", async () => {
    browser({ subscribed: SUB.endpoint });
    apiMock.get.mockResolvedValue({ data: { subscribed: true } });
    const clearAppBadge = vi.fn().mockResolvedValue(null);
    const setAppBadge = vi.fn().mockResolvedValue(null);
    Object.assign(navigator, { clearAppBadge, setAppBadge });
    vi.stubGlobal("Notification", { permission: "granted" });
    try {
      render(intl(<OrdersPushRow />));
      await waitFor(() => expect(theSwitch().getAttribute("aria-checked")).toBe("true"));
      expect(clearAppBadge).not.toHaveBeenCalled();
      fireEvent.click(theSwitch());
      await waitFor(() => expect(clearAppBadge).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(theSwitch().getAttribute("aria-checked")).toBe("false"));
      // The open dashboard reads the count again: the number stays off…
      showWaitingOnIcon(2);
      expect(setAppBadge).not.toHaveBeenCalled();
      fireEvent.click(theSwitch());
      await waitFor(() => expect(theSwitch().getAttribute("aria-checked")).toBe("true"));
      // …until she turns the notification on again.
      showWaitingOnIcon(2);
      expect(setAppBadge).toHaveBeenCalledWith(2);
    } finally {
      vi.unstubAllGlobals();
      delete navigator.clearAppBadge;
      delete navigator.setAppBadge;
    }
  });

  describe("the trial push (MEH-4882)", () => {
    const TEST_URL = `${URL}/test`;
    const theTest = () => screen.findByTestId("orders-push-test");
    const answer = async () => (await screen.findByTestId("orders-push-test-result")).textContent;
    beforeEach(() => {
      browser({ subscribed: SUB.endpoint });
      apiMock.get.mockResolvedValue({ data: { subscribed: true } });
    });

    it("is offered only while the switch is on, and goes to this browser", async () => {
      render(intl(<OrdersPushRow />));
      const button = await theTest();
      expect(button.textContent).toBe(MSG.push_test);
      fireEvent.click(button);
      expect(await answer()).toBe(MSG.push_test_sent);
      expect(apiMock.post).toHaveBeenCalledWith(TEST_URL, { endpoint: SUB.endpoint });
      fireEvent.click(theSwitch());
      await waitFor(() => expect(theSwitch().getAttribute("aria-checked")).toBe("false"));
      expect(screen.queryByTestId("orders-push-test")).toBeNull();
      expect(screen.queryByTestId("orders-push-test-result")).toBeNull();
    });

    it("says so after too many, and keeps the switch", async () => {
      apiMock.post.mockRejectedValue({ response: { status: 429 } });
      render(intl(<OrdersPushRow />));
      fireEvent.click(await theTest());
      expect(await answer()).toBe(MSG.push_test_limited);
      expect(apiMock.get).toHaveBeenCalledTimes(1);
    });

    it("a failed send says so; a browser the server dropped shows off", async () => {
      apiMock.post.mockRejectedValue({ response: { status: 502 } });
      render(intl(<OrdersPushRow />));
      fireEvent.click(await theTest());
      expect(await answer()).toBe(he.error.api.push_test_failed);
      // The read after the first failure must ask before the answer changes.
      await waitFor(() => expect(apiMock.get).toHaveBeenCalledTimes(2));
      apiMock.get.mockResolvedValue({ data: { subscribed: false } });
      fireEvent.click(await theTest());
      await waitFor(() => expect(theSwitch().getAttribute("aria-checked")).toBe("false"));
      apiMock.post.mockResolvedValue({ data: { subscribed: true } });
      expect(screen.getByText(he.error.api.push_test_failed)).toBeTruthy();
      // Turning it on again starts clean: the old answer is not about this.
      fireEvent.click(theSwitch());
      await waitFor(() => expect(theSwitch().getAttribute("aria-checked")).toBe("true"));
      expect(screen.queryByTestId("orders-push-test-result")).toBeNull();
    });

    it("drops a subscription the push service calls gone, and only that one", async () => {
      const { unsubscribe } = browser({ subscribed: SUB.endpoint });
      unsubscribe.mockResolvedValue(true);
      apiMock.post.mockRejectedValueOnce({ response: { status: 502 } });
      render(intl(<OrdersPushRow />));
      fireEvent.click(await theTest());
      expect(await answer()).toBe(he.error.api.push_test_failed);
      expect(unsubscribe).not.toHaveBeenCalled();
      apiMock.post.mockRejectedValueOnce({ response: { status: 410 } });
      fireEvent.click(await theTest());
      await waitFor(() => expect(unsubscribe).toHaveBeenCalledTimes(1));
      expect(await answer()).toBe(he.error.api.push_test_failed);
      // Its last read must not land in the next test, which holds its own.
      expect(await screen.findByTestId("orders-push-switch")).toBeTruthy();
    });

    it("while the state is read again after a failure, nothing can be switched", async () => {
      apiMock.post.mockRejectedValue({ response: { status: 502 } });
      render(intl(<OrdersPushRow />));
      const button = await theTest();
      let finish;
      apiMock.get.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
      fireEvent.click(button);
      expect(await answer()).toBe(he.error.api.push_test_failed);
      expect(screen.queryByTestId("orders-push-switch")).toBeNull();
      // The read hashes the endpoint first, off the main thread. Answering
      // before it has asked would let it settle after this test (red under load).
      await waitFor(() => expect(apiMock.get).toHaveBeenCalledTimes(2));
      await act(async () => finish({ data: { subscribed: true } }));
      expect(theSwitch().getAttribute("aria-checked")).toBe("true");
    });
  });

  it("does not fall back to putting the endpoint in a query if hashing fails", async () => {
    const digest = vi.fn().mockRejectedValue(new Error("no digest"));
    vi.stubGlobal("crypto", { subtle: { digest } });
    browser({ subscribed: SUB.endpoint });
    render(intl(<OrdersPushRow />));
    await waitFor(() => expect(digest).toHaveBeenCalledTimes(1));
    expect(apiMock.get).not.toHaveBeenCalled();
  });

  it("does not allow an opt-in before a delayed initial GET establishes the current state", async () => {
    browser({ subscribed: SUB.endpoint });
    let completeRead;
    apiMock.get.mockReturnValueOnce(new Promise((resolve) => { completeRead = resolve; }));
    render(intl(<OrdersPushRow />));
    await waitFor(() => expect(apiMock.get).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId("orders-push-switch")).toBeNull();
    expect(screen.getByTestId("orders-push-row")).toHaveAttribute("aria-busy", "true");
    expect(screen.getByTestId("orders-push-reading")).toHaveAttribute("aria-hidden", "true");
    expect(apiMock.post).not.toHaveBeenCalled();
    await act(async () => completeRead({ data: { subscribed: false } }));
    fireEvent.click(await screen.findByTestId("orders-push-switch"));
    await waitFor(() => expect(theSwitch().getAttribute("aria-checked")).toBe("true"));
    expect(apiMock.get).toHaveBeenCalledTimes(1);
    expect(apiMock.post).toHaveBeenCalledTimes(1);
  });

  it("keeps a failed status unknown until retry, including an already opted-in browser", async () => {
    browser({ subscribed: SUB.endpoint });
    apiMock.get.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ data: { subscribed: true } });
    render(intl(<OrdersPushRow />));
    const retry = await screen.findByTestId("orders-push-read-retry");
    expect(screen.queryByTestId("orders-push-switch")).toBeNull();
    fireEvent.click(retry);
    await waitFor(() => expect(theSwitch().getAttribute("aria-checked")).toBe("true"));
    expect(apiMock.post).not.toHaveBeenCalled();
  });

  it("a browser with no PushManager shows the line and cannot be switched on", () => {
    browser({ supported: false });
    render(intl(<OrdersPushRow />));
    expect(screen.getByTestId("orders-push-unavailable").textContent).toBe(MSG.push_unavailable);
    expect(theSwitch().hasAttribute("disabled")).toBe(true);
    expect(apiMock.get).not.toHaveBeenCalled();
  });

  it("on an iPhone tab with no PushManager, the add-to-home-screen steps show the share icon", () => {
    browser({ supported: false });
    Object.defineProperty(navigator, "userAgent", { configurable: true, value: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)" });
    try {
      render(intl(<OrdersPushRow />));
      const steps = screen.getByTestId("orders-push-ios-steps");
      expect(within(steps).getByRole("img", { name: "שיתוף" })).toBeTruthy();
      expect(steps.textContent).toContain("הוסף למסך הבית");
    } finally {
      delete navigator.userAgent;
    }
  });

  it("off an iPhone, the unsupported line shows without the iPhone steps", () => {
    browser({ supported: false });
    render(intl(<OrdersPushRow />));
    expect(screen.getByTestId("orders-push-unavailable")).toBeTruthy();
    expect(screen.queryByTestId("orders-push-ios-steps")).toBeNull();
  });

  it("a refused permission shows the line and saves nothing", async () => {
    browser({ permission: "default" });
    pushMock.requestPushPermission.mockResolvedValue(false);
    render(intl(<OrdersPushRow />));
    fireEvent.click(await screen.findByTestId("orders-push-switch"));
    const line = await screen.findByTestId("orders-push-unavailable");
    expect(line.textContent).toBe(MSG.push_unavailable);
    expect(apiMock.post).not.toHaveBeenCalled();
    expect(theSwitch().getAttribute("aria-checked")).toBe("false");
  });

  it("reconciles an opt-in that committed before its response was lost", async () => {
    browser({ permission: "granted", subscribed: SUB.endpoint });
    let finishStatusRead;
    const pendingStatus = new Promise((resolve) => { finishStatusRead = resolve; });
    apiMock.get
      .mockResolvedValueOnce({ data: { subscribed: false } })
      .mockReturnValueOnce(pendingStatus);
    let committed = false;
    apiMock.post.mockImplementationOnce(async () => {
      committed = true;
      throw new Error("response lost after commit");
    });

    render(intl(<OrdersPushRow />));
    const off = await screen.findByTestId("orders-push-switch");
    expect(off.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(off);
    await waitFor(() => expect(apiMock.get).toHaveBeenCalledTimes(2));
    expect(apiMock.post).toHaveBeenCalledTimes(1);
    expect(apiMock.post).toHaveBeenCalledWith(URL, SUB);
    expect(screen.queryByTestId("orders-push-switch")).toBeNull();

    expect(committed).toBe(true);
    await act(async () => finishStatusRead({ data: { subscribed: committed } }));
    expect((await screen.findByTestId("orders-push-switch")).getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByText(MSG.push_save_error)).not.toBeInTheDocument();
    expect(apiMock.delete).not.toHaveBeenCalled();
  });

  it("offers a read-only retry when reconciliation itself fails", async () => {
    browser({ permission: "granted", subscribed: SUB.endpoint });
    apiMock.get
      .mockResolvedValueOnce({ data: { subscribed: false } })
      .mockRejectedValueOnce(new Error("status temporarily unavailable"))
      .mockImplementationOnce(async () => ({ data: { subscribed: committed } }));
    let committed = false;
    apiMock.post.mockImplementationOnce(async () => {
      committed = true;
      throw new Error("response lost after commit");
    });

    render(intl(<OrdersPushRow />));
    fireEvent.click(await screen.findByTestId("orders-push-switch"));
    const retry = await screen.findByTestId("orders-push-read-retry");
    expect(apiMock.get).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId("orders-push-switch")).toBeNull();
    expect(screen.queryByText(MSG.push_save_error)).not.toBeInTheDocument();
    expect(screen.getAllByRole("alert")).toHaveLength(1);

    fireEvent.click(retry);
    await waitFor(() => expect(theSwitch().getAttribute("aria-checked")).toBe("true"));
    expect(apiMock.get).toHaveBeenCalledTimes(3);
    expect(screen.queryByText(MSG.push_save_error)).not.toBeInTheDocument();
    expect(committed).toBe(true);
    expect(apiMock.post).toHaveBeenCalledTimes(1);
    expect(apiMock.post).toHaveBeenCalledWith(URL, SUB);
    expect(apiMock.delete).not.toHaveBeenCalled();
  });

  it("a failed save says so and leaves the switch off", async () => {
    browser({ permission: "default" });
    apiMock.post.mockRejectedValue(new Error("500"));
    render(intl(<OrdersPushRow />));
    fireEvent.click(await screen.findByTestId("orders-push-switch"));
    expect(await screen.findByText(MSG.push_save_error)).toBeTruthy();
    await waitFor(() => expect(theSwitch().getAttribute("aria-checked")).toBe("false"));
  });
});
