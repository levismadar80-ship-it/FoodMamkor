/* eslint-disable no-restricted-syntax, testing-library/no-unnecessary-act -- the test reads storage, and waits for the sign-out */
/**
 * MEH-4650 — a deliberate sign-out ends the order notification on this
 * browser, whatever state the session is in, and the same person gets it back
 * when she signs in here again.
 *
 * Cells: it was on → one request with the browser's address, and a note for
 * her return; never on, or the request fails → no note; notifications not
 * allowed → no request; the session's own end never waits for it; back: the
 * same account → POST and the note is gone; another account → nothing; a
 * failed save → the note stays; the switch turned off → the note is gone.
 * A sign-out that did not reach the server (offline, 5xx) is asked for again:
 * when the connection returns, on the next visit signed out, and before
 * anything else when somebody signs in; a final refusal is not repeated.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useEffect } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import { AuthProvider, useAuth } from "../lib/auth-context.js";
import api from "../lib/api.js";
import { forgetOrderPushReturn, orderPushEndSettled, settleOrderPushHere } from "../lib/order-push-sign-out.js";

vi.mock("next-intl", () => ({ useTranslations: () => (key) => key }));
vi.mock("../lib/api.js", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("../lib/favorites-cache.js", () => ({ ensureFavoritesLoaded: vi.fn(), resetFavoritesCache: vi.fn() }));
vi.mock("../lib/guest-favorites-merge.js", () => ({ mergeGuestFavorites: () => Promise.resolve({}) }));
vi.mock("../lib/toast.js", () => ({ showToast: { info: vi.fn(), success: vi.fn(), error: vi.fn() } }));

const NOTE = "mehamakor.order_push_back";
const END = "mehamakor.order_push_end";
const ROW = "/api/producers/me/push-subscription";
const SUB = { endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys: { p256dh: "p", auth: "a" } };

const auth = {};
/** Everything that went out, in order. */
let went = [];

function Probe() {
  const now = useAuth();
  useEffect(() => void Object.assign(auth, now));
  return <p data-testid="who">{now.user?.name ?? "nobody"}</p>;
}

function browser(permission = "granted") {
  const live = { ...SUB, toJSON: () => SUB, unsubscribe: vi.fn() };
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { getRegistration: async () => ({ pushManager: { getSubscription: async () => live } }) },
  });
  vi.stubGlobal("Notification", { permission });
  return live;
}

/** @param {() => Promise<any>} answer what the server says about this browser */
function server(answer) {
  vi.stubGlobal("fetch", vi.fn((url, init) => {
    went.push(`${init.method} ${url}`);
    return answer();
  }));
}
const wasOn = (subscribed) => async () => ({ ok: true, json: async () => ({ subscribed }) });

async function signIn(id = "u1") {
  localStorage.setItem("token", "t1");
  api.get.mockResolvedValue({ data: { id, name: "דנה" } });
  render(<AuthProvider><Probe /></AuthProvider>);
  await waitFor(() => expect(screen.getByTestId("who").textContent).toBe("דנה"));
  await act(async () => {});
}

beforeEach(() => {
  localStorage.clear();
  went = [];
  api.post.mockReset().mockImplementation(async (url) => {
    went.push(`POST /api${url}`);
    return { data: {} };
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete (/** @type {any} */ (navigator).serviceWorker);
});

describe("signing out with the order notification on", () => {
  it("ends it on the server and keeps the browser's own subscription", async () => {
    const live = browser();
    server(wasOn(true));
    await signIn();
    await act(async () => auth.logout());
    expect(went.toSorted()).toEqual(["POST /api/auth/logout", `POST ${ROW}/sign-out`]);
    const [, init] = fetch.mock.calls[0];
    expect(JSON.parse(init.body)).toEqual({ endpoint: SUB.endpoint, account_id: "u1" });
    // It must not depend on the session: that token is often expired by now.
    expect(init.headers.Authorization).toBeUndefined();
    expect(init.keepalive).toBe(true);
    expect(live.unsubscribe).not.toHaveBeenCalled();
    await waitFor(() => expect(localStorage.getItem(NOTE)).toBe("u1"));
  });

  it.each([
    ["it was never on here", wasOn(false)],
    ["the server refuses", async () => ({ ok: false, status: 422, json: async () => ({ detail: "x" }) })],
    ["the request fails", () => Promise.reject(new Error("offline"))],
  ])("%s: nothing is noted, and she is signed out", async (_, answer) => {
    browser();
    server(answer);
    await signIn();
    await act(async () => auth.logout());
    expect(went).toContain("POST /api/auth/logout");
    expect(localStorage.getItem(NOTE)).toBeNull();
    expect(screen.getByTestId("who").textContent).toBe("nobody");
  });

  it.each([
    ["offline", () => Promise.reject(new Error("offline"))],
    ["the server is down", async () => ({ ok: false, status: 503, json: async () => ({}) })],
  ])("%s: asked again when the connection returns, and then not any more", async (_, fails) => {
    browser();
    server(fails);
    await signIn();
    await act(async () => auth.logout());
    expect(localStorage.getItem(END)).toBe("u1");
    server(wasOn(true));
    await act(async () => window.dispatchEvent(new Event("online")));
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ endpoint: SUB.endpoint, account_id: "u1" });
    await waitFor(() => expect(localStorage.getItem(END)).toBeNull());
    expect(localStorage.getItem(NOTE)).toBe("u1");
    await act(async () => window.dispatchEvent(new Event("online")));
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("a final refusal is not asked again", async () => {
    browser();
    server(async () => ({ ok: false, status: 422, json: async () => ({}) }));
    await signIn();
    await act(async () => auth.logout());
    expect(localStorage.getItem(END)).toBeNull();
  });

  it("notifications not allowed: no request but the sign-out", async () => {
    browser("default");
    server(wasOn(true));
    await signIn();
    await act(async () => auth.logout());
    expect(went).toEqual(["POST /api/auth/logout"]);
  });

  it("the end of the session never waits for it", async () => {
    browser();
    let answer;
    server(() => new Promise((done) => { answer = done; }));
    await signIn();
    await act(async () => auth.logout());
    expect(went).toContain("POST /api/auth/logout");
    expect(screen.getByTestId("who").textContent).toBe("nobody");
    // Back before the answer came: the return waits for it, then turns it on.
    settleOrderPushHere("u1");
    await act(async () => {});
    expect(went).not.toContain(`POST ${ROW}`);
    answer(await wasOn(true)());
    await waitFor(() => expect(went.at(-1)).toBe(`POST ${ROW}`));
    await waitFor(() => expect(localStorage.getItem(NOTE)).toBeNull());
  });
});

describe("a sign-out the server never heard of", () => {
  it("the next visit, signed out, ends it", async () => {
    browser();
    server(wasOn(true));
    localStorage.setItem(END, "u1");
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(went).toEqual([`POST ${ROW}/sign-out`]));
    await waitFor(() => expect(localStorage.getItem(END)).toBeNull());
  });

  it("the same account signs in: ended first, then on again for her", async () => {
    browser();
    server(wasOn(true));
    localStorage.setItem(END, "u1");
    await signIn("u1");
    await waitFor(() => expect(went).toEqual([`POST ${ROW}/sign-out`, `POST ${ROW}`]));
    await waitFor(() => expect(localStorage.getItem(NOTE)).toBeNull());
  });

  it("another account signs in: ended, and nothing is turned on for her", async () => {
    browser();
    server(wasOn(true));
    localStorage.setItem(END, "u1");
    await signIn("u2");
    await waitFor(() => expect(localStorage.getItem(END)).toBeNull());
    expect(went).toEqual([`POST ${ROW}/sign-out`]);
    expect(localStorage.getItem(NOTE)).toBe("u1");
  });

  it("the retry fails and her own comes back: the older sign-out does not end it later", async () => {
    browser();
    server(async () => ({ ok: false, status: 503, json: async () => ({}) }));
    localStorage.setItem(END, "u1");
    localStorage.setItem(NOTE, "u2");
    await signIn("u2");
    await waitFor(() => expect(went).toEqual([`POST ${ROW}/sign-out`, `POST ${ROW}`]));
    await waitFor(() => expect(localStorage.getItem(END)).toBeNull());
    await act(async () => window.dispatchEvent(new Event("online")));
    expect(went).toHaveLength(2);
  });

  it("the switch turned on since then: nothing is left to end", async () => {
    browser();
    server(wasOn(true));
    localStorage.setItem(END, "u1");
    orderPushEndSettled();
    await signIn("u2");
    expect(went).toEqual([]);
  });
});

/** Cache Storage as one map, the same for the page and for the worker. */
function cacheStorage() {
  const kept = new Map();
  vi.stubGlobal("caches", {
    open: async (name) => ({ put: async (key) => void kept.set(name, key) }),
    delete: async (name) => kept.delete(name),
    match: async (key, { cacheName }) => (kept.get(cacheName) === key ? {} : undefined),
  });
  return kept;
}

/** public/sw.js itself, answering one push with a fake notification centre. */
async function pushArrives(payload) {
  const handlers = {};
  const showNotification = vi.fn(async () => {});
  const setAppBadge = vi.fn(async () => {});
  vi.stubGlobal("self", {
    addEventListener: (name, fn) => void (handlers[name] = fn),
    registration: { showNotification },
    navigator: { setAppBadge },
  });
  vi.resetModules();
  await import("../public/sw.js");
  let done;
  handlers.push({ data: { json: () => payload }, waitUntil: (p) => void (done = p) });
  await done;
  return { text: showNotification.mock.calls[0][1].body, badge: setAppBadge.mock.calls.length };
}
const ORDER = { title: "הזמנה חדשה", body: "דנה · 2 פריטים", url: "/he/producer/dashboard/orders", app_badge: 3 };
const FAVORITE = { title: "מאפייה", body: "יש חדש", url: "/he/bakery" };

describe("storage blocked", () => {
  it("the sign-out request still goes out", async () => {
    browser();
    server(wasOn(true));
    await signIn();
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    try {
      await act(async () => auth.logout());
      await waitFor(() => expect(went).toContain(`POST ${ROW}/sign-out`));
    } finally {
      set.mockRestore();
    }
  });
});

describe("an order that arrives before the server heard of the sign-out", () => {
  it("names nobody and leaves the icon; other alerts do not change; confirmed → the mark is gone", async () => {
    browser();
    const kept = cacheStorage();
    server(() => Promise.reject(new Error("offline")));
    await signIn();
    expect(await pushArrives(ORDER)).toEqual({ text: ORDER.body, badge: 1 });
    await act(async () => auth.logout());
    await waitFor(() => expect(kept.size).toBe(1));
    const held = await pushArrives(ORDER);
    expect(held.text).not.toContain("דנה");
    expect(held.badge).toBe(0);
    expect((await pushArrives(FAVORITE)).text).toBe(FAVORITE.body);
    server(wasOn(true));
    await act(async () => window.dispatchEvent(new Event("online")));
    await waitFor(() => expect(kept.size).toBe(0));
    expect((await pushArrives(ORDER)).text).toBe(ORDER.body);
  });
});

describe("signing in again on that browser", () => {
  it("the same account gets the notification back", async () => {
    browser();
    localStorage.setItem(NOTE, "u1");
    await signIn("u1");
    await waitFor(() => expect(localStorage.getItem(NOTE)).toBeNull());
    expect(api.post).toHaveBeenCalledWith("/producers/me/push-subscription", SUB);
  });

  it("another account gets nothing, and the first one's note waits", async () => {
    browser();
    localStorage.setItem(NOTE, "u1");
    await signIn("u2");
    expect(went).toEqual([]);
    expect(localStorage.getItem(NOTE)).toBe("u1");
  });

  it("a failed save keeps the note for the next visit", async () => {
    browser();
    localStorage.setItem(NOTE, "u1");
    api.post.mockRejectedValue(new Error("offline"));
    await signIn("u1");
    await waitFor(() => expect(api.post).toHaveBeenCalledWith("/producers/me/push-subscription", SUB));
    await act(async () => {});
    expect(localStorage.getItem(NOTE)).toBe("u1");
  });

  it("turning the switch off herself drops the note", () => {
    localStorage.setItem(NOTE, "u1");
    forgetOrderPushReturn();
    expect(localStorage.getItem(NOTE)).toBeNull();
  });
});
