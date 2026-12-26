/**
 * MEH-4467 — «להיכנס בלי סיסמה» on /login: shown only where this browser
 * remembers a device, in its place from the first paint, and what each answer
 * leaves behind (signed in, window closed, removed in the settings).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import { renderHe } from "./helpers/render-with-he";
import api from "../lib/api.js";
import { AuthProvider, useAuth } from "../lib/auth-context.js";
import { getPasskeyAssertion } from "../lib/webauthn.js";
import { PASSKEY_DEVICE_KEY, deviceName } from "../lib/owner-passkey.js";
import { runFlagsScript } from "./helpers/run-flags-script";
import PasskeyLoginButton from "../components/PasskeyLoginButton.jsx";

const support = vi.hoisted(() => ({ on: true }));
vi.mock("../lib/api.js", () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
    interceptors: { request: { use: vi.fn() }, response: { use: vi.fn() } },
  },
}));
vi.mock("../lib/webauthn.js", () => ({
  getPasskeyAssertion: vi.fn(),
  passkeysSupported: () => support.on,
}));
vi.mock("../lib/favorites-cache.js", () => ({
  ensureFavoritesLoaded: vi.fn(),
  resetFavoritesCache: vi.fn(),
  setFavoritedLocal: vi.fn(),
}));

const CTA = he.auth.login.passkey_cta;
const LAST = he.auth.login.passkey_last;
const ASKED = { ticket: "tk", options: { challenge: "c", rpId: "site" } };
const onSuccess = vi.fn();
const onStart = vi.fn();
const auth = { current: /** @type {any} */ (null) };
function Grab() {
  auth.current = useAuth(); // eslint-disable-line react-hooks/immutability
  return null;
}
const page = () => (
  <AuthProvider>
    <Grab />
    <PasskeyLoginButton onSuccess={onSuccess} onStart={onStart} />
  </AuthProvider>
);
const button = () => screen.queryByTestId("passkey-login");
const answers = (verify) =>
  api.post.mockImplementation(async (url) => (url.endsWith("/login/options") ? { data: ASKED } : verify()));

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  support.on = true;
  api.get.mockResolvedValue({ data: { id: "u1", role: "producer", producer_id: "p" } });
  getPasskeyAssertion.mockResolvedValue({ id: "cred" });
});
afterEach(() => vi.unstubAllGlobals());

describe("who sees the button", () => {
  it("nobody who did not add a device here", () => {
    renderHe(page());
    expect(button()).toBeNull();
  });

  it("nobody in a browser that cannot", () => {
    localStorage.setItem(PASSKEY_DEVICE_KEY, "last");
    support.on = false;
    renderHe(page());
    expect(button()).toBeNull();
  });

  it("added: the button, with no «בפעם הקודמת»; last: with it", () => {
    localStorage.setItem(PASSKEY_DEVICE_KEY, "added");
    const view = renderHe(page());
    expect(button().textContent).toBe(CTA);
    expect(screen.queryByText(LAST)).toBeNull();
    view.unmount();
    localStorage.setItem(PASSKEY_DEVICE_KEY, "last");
    renderHe(page());
    expect(screen.getByText(LAST)).toBeTruthy();
  });
});

/** What the browser kept. @param {string} key */
// eslint-disable-next-line no-restricted-syntax -- a test reading what the screen stored, nothing on screen
const kept = (key) => localStorage.getItem(key);

describe("the first paint", () => {
  const html = document.documentElement;
  const flag = () => {
    html.removeAttribute("data-passkey-device");
    runFlagsScript();
    return html.getAttribute("data-passkey-device");
  };

  it("the server draws it, marked for app/globals.css to hide", () => {
    const view = renderToString(
      <NextIntlClientProvider locale="he" messages={he}>{page()}</NextIntlClientProvider>,
    );
    expect(view).toMatch(/^<div data-passkey-only="">/); // the outer box, so no gap is left on the page
    expect(view).toMatch(/data-passkey-last=""/);
  });

  it("<html> says what this browser remembers, and only a value we wrote", () => {
    vi.stubGlobal("PublicKeyCredential", function PublicKeyCredential() {});
    expect(flag()).toBeNull();
    localStorage.setItem(PASSKEY_DEVICE_KEY, "last");
    expect(flag()).toBe("last");
    localStorage.setItem(PASSKEY_DEVICE_KEY, "x");
    expect(flag()).toBeNull();
  });

  it("not in a browser that cannot", () => {
    vi.stubGlobal("PublicKeyCredential", undefined);
    localStorage.setItem(PASSKEY_DEVICE_KEY, "last");
    expect(flag()).toBeNull();
  });
});

describe("signing in", () => {
  it("the device answers: signed in, and it is the last way used", async () => {
    localStorage.setItem(PASSKEY_DEVICE_KEY, "added");
    answers(() => ({ data: { access_token: "tok" } }));
    renderHe(page());
    fireEvent.click(button());
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith(expect.objectContaining({ producer_id: "p" })));
    expect(api.post).toHaveBeenCalledWith("/auth/owner-passkey/login/verify", { ticket: "tk", credential: { id: "cred" } });
    expect(kept("token")).toBe("tok");
    expect(kept(PASSKEY_DEVICE_KEY)).toBe("last");
  });

  it("another way of signing in takes the mark off, and keeps the button", async () => {
    localStorage.setItem(PASSKEY_DEVICE_KEY, "last");
    api.post.mockResolvedValue({ data: { access_token: "tok" } });
    renderHe(page());
    await act(() => auth.current.login("a@example.com", "pw"));
    expect(kept(PASSKEY_DEVICE_KEY)).toBe("added");
  });

  it("the window was closed: nothing is said, the button waits", async () => {
    localStorage.setItem(PASSKEY_DEVICE_KEY, "last");
    answers(() => ({ data: {} }));
    getPasskeyAssertion.mockRejectedValue(Object.assign(new Error("x"), { name: "NotAllowedError" }));
    renderHe(page());
    fireEvent.click(button());
    await waitFor(() => expect(button().disabled).toBe(false));
    expect(screen.queryByTestId("passkey-login-error")).toBeNull();
    expect(kept("token")).toBeNull();
  });

  it("removed in the settings: said, the button goes, the device is told", async () => {
    const signalUnknownCredential = vi.fn();
    vi.stubGlobal("PublicKeyCredential", { signalUnknownCredential });
    localStorage.setItem(PASSKEY_DEVICE_KEY, "last");
    answers(() => {
      throw Object.assign(new Error("x"), {
        response: { status: 401, data: { detail: { code: "owner_passkey_unknown", message: "אי אפשר יותר" } } },
      });
    });
    renderHe(page());
    fireEvent.click(button());
    // Said where the button was, which is gone.
    expect((await screen.findByTestId("passkey-login-error")).textContent).toContain("אי אפשר יותר");
    await waitFor(() => expect(button()).toBeNull());
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(kept(PASSKEY_DEVICE_KEY)).toBeNull();
    expect(signalUnknownCredential).toHaveBeenCalledWith({ rpId: "site", credentialId: "cred" });
  });
});

describe("the name a new device gets", () => {
  it.each([
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)", 5, "iPhone"],
    ["Mozilla/5.0 (Linux; Android 16; Pixel 9)", 5, "Android"],
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64)", 0, "Windows"],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0, "Mac"],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5, "iPad"],
    ["Mozilla/5.0 (X11; Linux x86_64)", 0, null],
  ])("%s, %i fingers → %s", (userAgent, maxTouchPoints, name) => {
    vi.stubGlobal("navigator", { userAgent, maxTouchPoints });
    expect(deviceName()).toBe(name);
  });
});
