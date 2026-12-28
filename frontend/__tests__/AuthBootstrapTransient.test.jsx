/**
 * MEH-2467 — AuthProvider bootstrap: a transient failure of GET /auth/me
 * (network error, 5xx) must NOT discard the stored token. Only a server
 * verdict (401/403) may. Before this change the catch removed the token on
 * every failure, so a request that never reached the backend logged the
 * user out with nothing in the server logs — the 28.10 admin logouts.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { useState } from "react";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";
import { AuthProvider, useAuth } from "../lib/auth-context.js";
import { ORDER_AGAIN_HINT_KEY } from "../lib/order-again-hint.js";
import { getGuestFavoriteIds } from "../lib/guest-favorites.js";

vi.mock("next-intl", () => ({
  useTranslations: () => (key) => key,
}));

// What Vercel answers when it challenges a request: an HTML page, not our JSON.
const CHALLENGE_PAGE = "<!DOCTYPE html><html><title>Vercel Security Checkpoint</title></html>";

const apiGet = vi.fn();
const apiPost = vi.fn(() => Promise.resolve({ data: {} }));
vi.mock("../lib/api.js", () => ({
  default: {
    get: (...a) => apiGet(...a),
    patch: vi.fn(),
    post: (...a) => apiPost(...a),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  },
}));

vi.mock("../lib/favorites-cache.js", () => ({
  ensureFavoritesLoaded: vi.fn(),
  resetFavoritesCache: vi.fn(),
  setFavoritedLocal: vi.fn(),
}));


vi.mock("../lib/toast.js", () => {
  const showToast = vi.fn();
  showToast.success = vi.fn();
  showToast.error = vi.fn();
  showToast.info = vi.fn();
  return { showToast };
});

function Probe() {
  const { user, loading } = useAuth();
  if (loading) return <p>loading</p>;
  return <p data-testid="user">{user ? user.name : "null"}</p>;
}

// The backend's own 401/403 always carries `detail`; `data` overrides it with
// what something in front of the backend answers.
function axiosError(status, data = { detail: "לא מחובר" }) {
  const err = new Error(status ? `Request failed with status code ${status}` : "Network Error");
  if (status) err.response = { status, data };
  else err.code = "ERR_NETWORK";
  return err;
}

async function bootWith(error) {
  localStorage.setItem("token", "jwt");
  localStorage.setItem("user", JSON.stringify({ id: "u1", name: "ספיר" }));
  apiGet.mockRejectedValueOnce(error);
  render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  );
  await screen.findByTestId("user");
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.clearAllMocks();
});

describe("AuthProvider bootstrap — transient /auth/me failure (MEH-2467)", () => {
  it("Network Error: the token stays, nobody is logged out", async () => {
    await bootWith(axiosError(null));
    expect(localStorage.getItem("token")).toBe("jwt");
    expect(localStorage.getItem("user")).not.toBeNull();
    expect(screen.getByTestId("user").textContent).toBe("null");
  });

  it("503: the token stays", async () => {
    await bootWith(axiosError(503));
    expect(localStorage.getItem("token")).toBe("jwt");
  });

  it("401: the token is removed (the verdict path is unchanged)", async () => {
    await bootWith(axiosError(401));
    expect(localStorage.getItem("token")).toBeNull();
    expect(localStorage.getItem("user")).toBeNull();
  });

  it("403 from our server (blocked account): the token is removed", async () => {
    await bootWith(axiosError(403, { detail: "חשבון חסום" }));
    expect(localStorage.getItem("token")).toBeNull();
  });

  // MEH-2467: the request never reached our server, so nothing was decided.
  it.each([403, 401])("%i from Vercel's own page: the token and user stay", async (status) => {
    await bootWith(axiosError(status, CHALLENGE_PAGE));
    // eslint-disable-next-line no-restricted-syntax -- a test reading what the provider left in storage, nothing on screen
    expect(localStorage.getItem("token")).toBe("jwt");
    // eslint-disable-next-line no-restricted-syntax -- a test reading what the provider left in storage, nothing on screen
    expect(localStorage.getItem("user")).not.toBeNull();
  });
});

// MEH-3172: the same split, exposed as a flag the layouts read.
function FlagProbe() {
  const { loading, authUnreachable } = useAuth();
  if (loading) return <p>loading</p>;
  return <p data-testid="flag">{String(authUnreachable)}</p>;
}

// MEH-4142: the flag div can render "false" before the boot effect sets the
// flag, so wait for the expected value instead of reading the first render.
async function expectFlagAfter(error, expected) {
  localStorage.setItem("token", "jwt");
  apiGet.mockRejectedValueOnce(error);
  render(
    <AuthProvider>
      <FlagProbe />
    </AuthProvider>,
  );
  await waitFor(() => expect(screen.getByTestId("flag").textContent).toBe(expected));
}

describe("AuthProvider — authUnreachable (MEH-3172)", () => {
  it("Network Error with a stored token → unreachable", async () => {
    await expectFlagAfter(axiosError(null), "true");
  });

  it("502 → unreachable", async () => {
    await expectFlagAfter(axiosError(502), "true");
  });

  it("403 from Vercel's own page → unreachable, with a retry (MEH-2467)", async () => {
    await expectFlagAfter(axiosError(403, CHALLENGE_PAGE), "true");
  });

  it("401 → not unreachable (a real sign-out)", async () => {
    await expectFlagAfter(axiosError(401), "false");
  });

  it("no stored token → not unreachable", async () => {
    render(
      <AuthProvider>
        <FlagProbe />
      </AuthProvider>,
    );
    expect((await screen.findByTestId("flag")).textContent).toBe("false");
    expect(apiGet).not.toHaveBeenCalled();
  });
});

// MEH-3172: the real provider's retry and the paths that must clear the flag.
function RetryProbe() {
  const { user, loading, authUnreachable, retrySession, logout } = useAuth();
  if (loading) return <p data-testid="loading">loading</p>;
  return (
    <div>
      <p data-testid="state">{`${user ? user.name : "null"}|${authUnreachable}`}</p>
      <button onClick={retrySession}>retry</button>
      <button onClick={logout}>logout</button>
    </div>
  );
}

// MEH-4142: the state div is in the DOM before the boot effect settles
// (React 19 under CI load), so wait for the value, not for the element.
async function bootUnreachable() {
  localStorage.setItem("token", "jwt");
  apiGet.mockRejectedValueOnce(axiosError(502));
  render(
    <AuthProvider>
      <RetryProbe />
    </AuthProvider>,
  );
  await waitFor(() => expect(screen.getByTestId("state").textContent).toBe("null|true"));
}

describe("AuthProvider — retrySession and clearing the flag (MEH-3172)", () => {
  it("502 → retry → 200: user set, flag cleared, and loading in between", async () => {
    await bootUnreachable();
    let resolve;
    apiGet.mockReturnValueOnce(new Promise((r) => { resolve = r; }));
    fireEvent.click(screen.getByText("retry"));
    // While the retry is in flight the layouts must see loading, not "signed out".
    expect(screen.getByTestId("loading")).toBeTruthy();
    await act(async () => resolve({ data: { id: "u1", name: "ספיר" } }));
    await waitFor(() => expect(screen.getByTestId("state").textContent).toBe("ספיר|false"));
    expect(apiGet).toHaveBeenCalledTimes(2);
  });

  it("502 → retry → 401: token removed, flag cleared (a real sign-out)", async () => {
    await bootUnreachable();
    apiGet.mockRejectedValueOnce(axiosError(401));
    fireEvent.click(screen.getByText("retry"));
    await waitFor(() => expect(screen.getByTestId("state").textContent).toBe("null|false"));
    expect(localStorage.getItem("token")).toBeNull();
  });

  it("flag true → logout(): flag cleared, token removed", async () => {
    await bootUnreachable();
    localStorage.setItem(ORDER_AGAIN_HINT_KEY, "1");
    localStorage.setItem("guest_favorites", '["left-behind"]');
    const removeItem = vi.spyOn(Storage.prototype, "removeItem");
    try {
      fireEvent.click(screen.getByText("logout"));
      // MEH-4785: a save that never reached this account must not reach the next.
      expect(getGuestFavoriteIds()).toEqual([]);
      expect(screen.getByTestId("state").textContent).toBe("null|false");
      expect(localStorage.getItem("token")).toBeNull();
      const removedLocalHint = removeItem.mock.calls.some(
        ([key], i) => key === ORDER_AGAIN_HINT_KEY && removeItem.mock.contexts[i] === localStorage,
      );
      expect(removedLocalHint).toBe(true);
    } finally {
      removeItem.mockRestore();
    }
  });

  it("flag true → auth:expired event: flag cleared", async () => {
    await bootUnreachable();
    localStorage.setItem("guest_favorites", '["still-hers"]');
    act(() => { window.dispatchEvent(new Event("auth:expired")); });
    expect(screen.getByTestId("state").textContent).toBe("null|false");
    expect(getGuestFavoriteIds()).toEqual(["still-hers"]);
  });
});

// MEH-4467: «יציאה מכל המכשירים האחרים» happens on the POST. The profile read
// after it is a refresh; its failure used to reach the card as «it failed».
function LogoutAllProbe() {
  const { loading, logoutAllDevices } = useAuth();
  const [result, setResult] = useState("");
  if (loading) return <p>loading</p>;
  return (
    <button
      type="button"
      onClick={() => logoutAllDevices().then(() => setResult("done"), () => setResult("failed"))}
    >
      out {result}
    </button>
  );
}

describe("AuthProvider — logoutAllDevices (MEH-4467)", () => {
  async function pressAfter(post) {
    localStorage.setItem("token", "jwt");
    apiGet.mockResolvedValueOnce({ data: { id: "u1", name: "דנה" } });
    apiPost.mockImplementation(post);
    render(
      <AuthProvider>
        <LogoutAllProbe />
      </AuthProvider>,
    );
    const button = await screen.findByRole("button");
    apiGet.mockRejectedValueOnce(axiosError(null));
    fireEvent.click(button);
    return button;
  }

  it("the devices are out and only the profile re-read fails: reported as done, new token kept", async () => {
    const button = await pressAfter(() => Promise.resolve({ data: { access_token: "jwt-2" } }));
    await waitFor(() => expect(button).toHaveTextContent("out done"));
    // eslint-disable-next-line no-restricted-syntax -- a test reading what the provider left in storage, nothing on screen
    expect(localStorage.getItem("token")).toBe("jwt-2");
  });

  it("the request itself fails: reported as failed", async () => {
    const button = await pressAfter(() => Promise.reject(axiosError(503)));
    await waitFor(() => expect(button).toHaveTextContent("out failed"));
  });

  // MEH-4650: the other devices stop hearing new orders; this browser names
  // its own push address so its notification stays on.
  describe("this browser's order notification", () => {
    afterEach(() => {
      delete navigator.serviceWorker;
    });
    function browserWith(sub) {
      Object.defineProperty(navigator, "serviceWorker", {
        configurable: true,
        value: { getRegistration: async () => ({ pushManager: { getSubscription: async () => sub } }) },
      });
    }

    it("a browser that hears orders sends its address to keep", async () => {
      browserWith({ endpoint: "https://fcm.googleapis.com/fcm/send/this-one" });
      const button = await pressAfter(() => Promise.resolve({ data: { access_token: "jwt-2" } }));
      await waitFor(() => expect(button).toHaveTextContent("out done"));
      expect(apiPost).toHaveBeenCalledWith("/auth/logout-all-devices", {
        keep_endpoint: "https://fcm.googleapis.com/fcm/send/this-one",
      });
    });

    it("a browser with no notification sends no body", async () => {
      browserWith(null);
      const button = await pressAfter(() => Promise.resolve({ data: { access_token: "jwt-2" } }));
      await waitFor(() => expect(button).toHaveTextContent("out done"));
      expect(apiPost).toHaveBeenCalledWith("/auth/logout-all-devices", undefined);
    });
  });
});
