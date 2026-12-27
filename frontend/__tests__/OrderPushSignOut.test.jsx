/* eslint-disable no-restricted-syntax, testing-library/no-unnecessary-act -- the test reads storage, and waits for the sign-out */
/**
 * MEH-4650 — a deliberate sign-out ends the order notification on this
 * browser, before the session itself, and the same person gets it back when
 * she signs in here again.
 *
 * Cells: on → DELETE with her token, then /auth/logout, and a note for her
 * return; never turned on, or not a business (403) → nothing deleted, no note;
 * notifications not allowed → no extra request, the sign-out goes at once; a
 * network that never answers → the sign-out still goes, within 2 s; back: the
 * same account → POST and the note is gone; another account → nothing.
 */
import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useEffect } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import { AuthProvider, useAuth } from "../lib/auth-context.js";
import api from "../lib/api.js";

vi.mock("next-intl", () => ({ useTranslations: () => (key) => key }));
vi.mock("../lib/api.js", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("../lib/favorites-cache.js", () => ({ ensureFavoritesLoaded: vi.fn(), resetFavoritesCache: vi.fn() }));
vi.mock("../lib/guest-favorites-merge.js", () => ({ mergeGuestFavorites: () => Promise.resolve({}) }));
vi.mock("../lib/toast.js", () => ({ showToast: { info: vi.fn(), success: vi.fn(), error: vi.fn() } }));

const NOTE = "mehamakor.order_push_back";
const ROW = "/api/producers/me/push-subscription";
const SUB = { endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys: { p256dh: "p", auth: "a" } };
const LIMIT_MS = 2000;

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

/** @param {() => Promise<any>} status what the server says about this browser */
function server(status) {
  vi.stubGlobal("fetch", vi.fn((url, init = {}) => {
    const method = init.method ?? "GET";
    went.push(`${method} ${String(url).split("?")[0]}`);
    return method === "GET" ? status() : Promise.resolve({ ok: true });
  }));
}
const isOn = (subscribed) => async () => ({ ok: true, json: async () => ({ subscribed }) });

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
  vi.stubGlobal("crypto", webcrypto);
  api.post.mockReset().mockImplementation(async (url) => {
    went.push(`POST /api${url}`);
    return { data: {} };
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete (/** @type {any} */ (navigator).serviceWorker);
});

describe("signing out with the order notification on", () => {
  it("ends it with her token before the session, and keeps the browser's own subscription", async () => {
    const live = browser();
    server(isOn(true));
    await signIn();
    await act(async () => auth.logout());
    expect(went).toEqual([`GET ${ROW}`, `DELETE ${ROW}`, "POST /api/auth/logout"]);
    const [, init] = fetch.mock.calls[1];
    expect(init.headers.Authorization).toBe("Bearer t1");
    expect(JSON.parse(init.body)).toEqual({ endpoint: SUB.endpoint });
    // The endpoint is a secret address: only its digest goes in a URL.
    expect(fetch.mock.calls[0][0]).not.toContain("fcm");
    expect(live.unsubscribe).not.toHaveBeenCalled();
    expect(localStorage.getItem(NOTE)).toBe("u1");
    expect(localStorage.getItem("token")).toBeNull();
  });

  it.each([
    ["it was never on here", isOn(false)],
    ["the account has no business", async () => ({ ok: false, json: async () => ({}) })],
    ["the request fails", () => Promise.reject(new Error("offline"))],
  ])("%s: nothing is deleted, nothing noted, and she is signed out", async (_, status) => {
    browser();
    server(status);
    await signIn();
    await act(async () => auth.logout());
    expect(went).toEqual([`GET ${ROW}`, "POST /api/auth/logout"]);
    expect(localStorage.getItem(NOTE)).toBeNull();
  });

  it("notifications not allowed: the sign-out goes at once, with no other request", async () => {
    browser("default");
    server(isOn(true));
    await signIn();
    act(() => void auth.logout());
    expect(went).toEqual(["POST /api/auth/logout"]);
  });

  it("a network that never answers does not hold the sign-out past the limit", async () => {
    browser();
    server(() => new Promise(() => {}));
    await signIn();
    vi.useFakeTimers();
    let done;
    act(() => { done = auth.logout(); });
    expect(screen.getByTestId("who").textContent).toBe("nobody");
    await act(async () => { await vi.advanceTimersByTimeAsync(LIMIT_MS); await done; });
    expect(went.at(-1)).toBe("POST /api/auth/logout");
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
    expect(localStorage.getItem(NOTE)).toBe("u1");
  });
});
