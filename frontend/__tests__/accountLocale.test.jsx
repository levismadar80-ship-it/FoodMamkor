// MEH-4467: the account keeps the language of the site its owner uses, so an
// email that comes later is in it.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, renderHook, waitFor } from "@testing-library/react";

const { get, put } = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(() => Promise.resolve({})) }));
vi.mock("@/lib/api", () => ({
  default: {
    get,
    put,
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  },
}));
vi.mock("next-intl", () => ({ useTranslations: () => (/** @type {string} */ key) => key }));
vi.mock("@/lib/favorites-cache", () => ({
  ensureFavoritesLoaded: vi.fn(),
  resetFavoritesCache: vi.fn(),
  setFavoritedLocal: vi.fn(),
}));

import { AuthProvider } from "@/lib/auth-context";
import { useAccountLocale } from "@/lib/account-locale";

const at = (path) => window.history.replaceState({}, "", path);

describe("the language kept on the account", () => {
  beforeEach(() => {
    put.mockClear();
    at("/");
  });

  it.each([
    ["the English site, nothing kept yet", "/en/favorites", null, "en"],
    ["back on the Hebrew site", "/favorites", "en", "he"],
  ])("is sent: %s", (_name, path, locale, sent) => {
    at(path);
    renderHook(() => useAccountLocale({ id: "u1", locale }));
    expect(put.mock.calls).toEqual([["/users/me/locale", null, { params: { locale: sent } }]]);
  });

  it.each([
    ["already kept", "/en", { id: "u1", locale: "en" }],
    ["Hebrew site, nothing kept", "/", { id: "u1", locale: null }],
    ["a business whose address starts with en", "/english-bakery", { id: "u1", locale: null }],
    ["signed out", "/en", null],
    ["a server from before the field", "/en", { id: "u1" }],
  ])("is not sent: %s", (_name, path, user) => {
    at(path);
    renderHook(() => useAccountLocale(user));
    expect(put).not.toHaveBeenCalled();
  });

  it("is sent once for one account, and again for another", () => {
    at("/en");
    const { rerender } = renderHook(({ user }) => useAccountLocale(user), {
      initialProps: { user: { id: "u1", locale: null } },
    });
    rerender({ user: { id: "u1", locale: null } });
    expect(put).toHaveBeenCalledTimes(1);
    rerender({ user: { id: "u2", locale: null } });
    expect(put).toHaveBeenCalledTimes(2);
  });

  it("is sent again after she signed out and back in, if the account changed meanwhile", () => {
    at("/en");
    const { rerender } = renderHook(({ user }) => useAccountLocale(user), {
      initialProps: { user: { id: "u1", locale: null } },
    });
    rerender({ user: null });
    rerender({ user: { id: "u1", locale: "he" } });
    expect(put).toHaveBeenCalledTimes(2);
  });

  it("a failed request is quiet, and tried again when the account is next read", async () => {
    put.mockReturnValueOnce(Promise.reject(new Error("down")));
    at("/en");
    const { rerender } = renderHook(({ user }) => useAccountLocale(user), {
      initialProps: { user: { id: "u1", locale: null } },
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(put).toHaveBeenCalledTimes(1);
    rerender({ user: { id: "u1", locale: null } });
    expect(put).toHaveBeenCalledTimes(2);
  });

  it("the site itself sends it, when a signed-in account loads on the English site", async () => {
    at("/en");
    localStorage.setItem("token", "jwt");
    get.mockResolvedValue({ data: { id: "u1", name: "Dana", locale: null } });
    render(
      <AuthProvider>
        <p>page</p>
      </AuthProvider>,
    );
    await waitFor(() =>
      expect(put).toHaveBeenCalledWith("/users/me/locale", null, { params: { locale: "en" } }),
    );
    localStorage.clear();
  });
});
