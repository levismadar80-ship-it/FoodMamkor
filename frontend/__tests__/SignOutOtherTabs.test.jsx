/* eslint-disable no-restricted-syntax, testing-library/no-unnecessary-act -- the test plays the other tab: it reads storage, and waits for the listener */
/**
 * MEH-4467 — she signs out in one tab; another open tab must not keep showing
 * her. The session is one per browser, the user in memory is one per tab.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useEffect } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import { AuthProvider, useAuth } from "../lib/auth-context.js";
import api from "../lib/api.js";
import { onSignOut } from "../lib/sign-out-cleanup.js";

vi.mock("next-intl", () => ({ useTranslations: () => (key) => key }));
const me = vi.hoisted(() => ({ current: { id: "u1", name: "דנה" } }));
vi.mock("../lib/api.js", () => ({
  default: { get: vi.fn(() => Promise.resolve({ data: me.current })), post: vi.fn(() => Promise.resolve({ data: {} })) },
}));
vi.mock("../lib/favorites-cache.js", () => ({ ensureFavoritesLoaded: vi.fn(), resetFavoritesCache: vi.fn() }));
vi.mock("../lib/guest-favorites-merge.js", () => ({ mergeGuestFavorites: () => Promise.resolve({}) }));
const toast = vi.hoisted(() => ({ info: vi.fn(), success: vi.fn(), error: vi.fn() }));
vi.mock("../lib/toast.js", () => ({ showToast: toast }));

const forgotten = vi.fn();
onSignOut(forgotten);

const auth = {};
function Name() {
  const now = useAuth();
  useEffect(() => void Object.assign(auth, now));
  return <p data-testid="who">{now.user?.name ?? "nobody"}</p>;
}
const who = () => screen.getByTestId("who").textContent;

/** What the browser does in every other tab when one tab changes the token. */
const tokenEvent = (newValue) =>
  act(async () => {
    window.dispatchEvent(new StorageEvent("storage", { key: "token", oldValue: "t1", newValue }));
  });

async function openTab() {
  localStorage.setItem("token", "t1");
  render(<AuthProvider><Name /></AuthProvider>);
  await waitFor(() => expect(who()).toBe("דנה"));
  await act(async () => {}); // the listener is added in an effect, after the paint
}

describe("signing out in another tab", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    me.current = { id: "u1", name: "דנה" };
    vi.clearAllMocks();
  });
  afterEach(() => vi.clearAllMocks());

  it("signs this tab out too, with what it held in memory and in its own storage", async () => {
    await openTab();
    sessionStorage.setItem("review_draft_stars_7", "4");
    localStorage.setItem("mehamakor.signed_out_at", "1");
    localStorage.removeItem("token");
    await tokenEvent(null);
    expect(who()).toBe("nobody");
    expect(forgotten).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem("review_draft_stars_7")).toBeNull();
    expect(toast.info).not.toHaveBeenCalled();
  });

  it("the tab that signs out leaves the sign for the others", async () => {
    await openTab();
    act(() => auth.logout());
    expect(localStorage.getItem("mehamakor.signed_out_at")).toBeTruthy();
    expect(localStorage.getItem("token")).toBeNull();
  });

  it("shows the next person when somebody else signed in there, and keeps their session", async () => {
    await openTab();
    me.current = { id: "u2", name: "נועם" };
    localStorage.setItem("mehamakor.signed_out_at", "1");
    localStorage.setItem("token", "t2");
    await tokenEvent("t2");
    await waitFor(() => expect(who()).toBe("נועם"));
    expect(localStorage.getItem("token")).toBe("t2");
    expect(forgotten).toHaveBeenCalledTimes(1);
  });

  it("a session that only expired there says «sign in again» and keeps what is typed here", async () => {
    await openTab();
    localStorage.removeItem("token");
    await tokenEvent(null);
    expect(who()).toBe("nobody");
    expect(toast.info).toHaveBeenCalledTimes(1);
    expect(forgotten).not.toHaveBeenCalled();
  });

  it("a renewed token changes nothing", async () => {
    await openTab();
    localStorage.setItem("token", "t1b");
    await tokenEvent("t1b");
    expect(who()).toBe("דנה");
    expect(toast.info).not.toHaveBeenCalled();
  });

  it("the next person signs in there after the sign-out: this tab shows them, not a guest", async () => {
    await openTab();
    localStorage.setItem("mehamakor.signed_out_at", "1");
    localStorage.removeItem("token");
    await tokenEvent(null);
    me.current = { id: "u2", name: "נועם" };
    localStorage.setItem("token", "t2");
    await tokenEvent("t2");
    await waitFor(() => expect(who()).toBe("נועם"));
    expect(forgotten).toHaveBeenCalledTimes(1);
  });

  it("a sign-out that happens while this tab is still loading is not missed", async () => {
    let answer;
    api.get.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    localStorage.setItem("token", "t1");
    render(<AuthProvider><Name /></AuthProvider>);
    localStorage.setItem("mehamakor.signed_out_at", "1");
    localStorage.removeItem("token");
    await tokenEvent(null);
    await act(async () => answer({ data: me.current }));
    await waitFor(() => expect(auth.loading).toBe(false));
    expect(who()).toBe("nobody");
  });

  it("her session expired here, and she signs out there later: what she typed here goes too", async () => {
    await openTab();
    localStorage.removeItem("token");
    await tokenEvent(null);
    expect(forgotten).not.toHaveBeenCalled();
    localStorage.setItem("token", "t3");
    await tokenEvent("t3");
    await waitFor(() => expect(who()).toBe("דנה"));
    localStorage.setItem("mehamakor.signed_out_at", "1");
    localStorage.removeItem("token");
    await tokenEvent(null);
    expect(who()).toBe("nobody");
    expect(forgotten).toHaveBeenCalledTimes(1);
  });

  it("a tab nobody signed in to keeps its page when somebody signs out elsewhere", async () => {
    render(<AuthProvider><Name /></AuthProvider>);
    await waitFor(() => expect(auth.loading).toBe(false));
    localStorage.setItem("mehamakor.signed_out_at", "1");
    await tokenEvent(null);
    expect(auth.signOutCount).toBe(0);
  });

  it("another person in place of her: no moment reads as «signed out»", async () => {
    await openTab();
    let answer;
    api.get.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    localStorage.setItem("mehamakor.signed_out_at", "1");
    localStorage.setItem("token", "t2");
    await tokenEvent("t2");
    expect(auth.user).toBeNull();
    expect(auth.loading).toBe(true);
    await act(async () => answer({ data: { id: "u2", name: "נועם" } }));
    await waitFor(() => expect(who()).toBe("נועם"));
    expect(auth.loading).toBe(false);
  });
});
