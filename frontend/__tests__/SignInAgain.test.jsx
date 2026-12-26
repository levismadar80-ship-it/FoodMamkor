/* eslint-disable no-restricted-syntax, testing-library/no-unnecessary-act -- the test plays the browser: it reads storage and sends its events */
/**
 * MEH-4467: the session ends while someone fills a form. The words stay, and
 * they never reach another account. Runs the real provider and the real cover;
 * only the server's answers are made up.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useEffect, useState } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import api from "../lib/api.js";
import messages from "../messages/he.json";
import { AuthProvider, useAuth } from "../lib/auth-context.js";
import SignInAgain, { maskedEmail } from "../components/auth/SignInAgain.jsx";
import ForgetOnSignOut from "../components/ForgetOnSignOut.jsx";
import Button from "../components/ui/Button.jsx";
import Dialog from "../components/ui/Dialog.jsx";
import { forgetPageUse, pagePaused } from "../lib/page-in-use.js";
import { onSignOut } from "../lib/sign-out-cleanup.js";

const dana = { id: "u1", name: "דנה", role: "producer", producer_id: "p1", email: "dana@example.com" };
const noam = { id: "u2", name: "נועם", role: "user", email: "noam@example.com" };
const server = vi.hoisted(() => ({ me: /** @type {any} */ (null), login: vi.fn() }));
vi.mock("../lib/api.js", () => ({
  default: {
    get: vi.fn(() => Promise.resolve({ data: { ...server.me } })),
    post: vi.fn((url) => (url === "/auth/login" ? server.login() : Promise.resolve({ data: {} }))),
  },
}));
vi.mock("../lib/favorites-cache.js", () => ({ ensureFavoritesLoaded: vi.fn(), resetFavoritesCache: vi.fn() }));
vi.mock("../lib/guest-favorites-merge.js", () => ({ mergeGuestFavorites: () => Promise.resolve({}) }));
const toast = vi.hoisted(() => ({ info: vi.fn(), success: vi.fn(), error: vi.fn() }));
vi.mock("../lib/toast.js", () => ({ showToast: toast }));
vi.mock("../i18n/navigation", async () => ({
  Link: (await import("./helpers/plain-link")).PlainLink,
  usePathname: () => "/x",
  useRouter: () => ({ push: vi.fn() }),
}));

const forgotten = vi.fn();
onSignOut(forgotten);
const reads = vi.fn();
const closed = vi.fn();
const auth = /** @type {any} */ ({});

/** A page behind a gate, as the dashboard's are: no user, no page. */
function Page({ inDialog }) {
  const now = useAuth();
  const { user } = now;
  const [text, setText] = useState("");
  useEffect(() => void Object.assign(auth, now));
  useEffect(() => { if (user) reads(user.id); }, [user]);
  if (!user) return <p>login page</p>;
  const field = <input aria-label="שם" value={text} onChange={(e) => setText(e.target.value)} />;
  return (
    <main>
      <p data-testid="who">{user.name}</p>
      {inDialog ? <Dialog label="טופס" onClose={closed}>{field}<Button>שמירה</Button></Dialog> : field}
    </main>
  );
}

async function openPage({ as = dana, ...props } = {}) {
  server.me = as;
  localStorage.setItem("token", "t1");
  const { unmount } = render(
    <NextIntlClientProvider locale="he" messages={messages}>
      <AuthProvider><ForgetOnSignOut><Page {...props} /></ForgetOnSignOut><SignInAgain /></AuthProvider>
    </NextIntlClientProvider>,
  );
  await screen.findByTestId("who");
  await act(async () => {});
  return unmount;
}
const field = () => screen.getByLabelText("שם");
const type = () => fireEvent.input(field(), { target: { value: "עוגת גבינה" } });
const expire = () => act(async () => {
  localStorage.removeItem("token");
  window.dispatchEvent(new CustomEvent("auth:expired"));
});
const cover = () => screen.queryByTestId("sign-in-again");

/** @param {any} who */
async function signInAs(who) {
  server.me = who;
  server.login.mockResolvedValue({ data: { access_token: "t2" } });
  fireEvent.change(await screen.findByLabelText(/^מייל/), { target: { value: who.email } });
  fireEvent.change(screen.getByLabelText(/^סיסמה/), { target: { value: "pw" } });
  fireEvent.click(screen.getByTestId("again-submit"));
  await waitFor(() => expect(cover()).toBeNull());
}

describe("the session ends in the middle of a form", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    forgetPageUse();
    vi.clearAllMocks();
  });

  it("the same account signs in and goes on: the words are there and nothing was read again", async () => {
    await openPage();
    type();
    await expire();
    expect(cover()).not.toBeNull();
    expect(field().value).toBe("עוגת גבינה");
    expect(field().closest("[inert]")).not.toBeNull();
    await signInAs(dana);
    expect(field().value).toBe("עוגת גבינה");
    expect(field().closest("[inert]")).toBeNull();
    expect(reads).toHaveBeenCalledTimes(1);
    expect(forgotten).not.toHaveBeenCalled();
    expect(localStorage.getItem("token")).toBe("t2");
    // and a second time, later
    await expire();
    expect(cover()).not.toBeNull();
  });

  it("nothing of what was typed, and no full address, is stored or shown", async () => {
    await openPage();
    type();
    await expire();
    const kept = JSON.stringify([{ ...localStorage }, { ...sessionStorage }]);
    expect(kept).not.toContain("עוגת");
    expect(cover().textContent).toContain("d•••@example.com");
    expect(cover().textContent).not.toContain("dana@");
    expect(cover().className).toContain("bg-background");
  });

  it("another account signs in: the words and everything of the first person are gone", async () => {
    await openPage();
    type();
    localStorage.setItem("contact_history", "x");
    sessionStorage.setItem("review_draft_stars_7", "4");
    await expire();
    await signInAs(noam);
    expect(screen.getByTestId("who").textContent).toBe("נועם");
    expect(field().value).toBe("");
    expect(forgotten).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem("contact_history")).toBeNull();
    expect(sessionStorage.getItem("review_draft_stars_7")).toBeNull();
    expect(localStorage.getItem("token")).toBe("t2");
    expect(localStorage.getItem("mehamakor.left_open_by")).toBeNull();
  });

  it("until the first person's page is gone, nothing can be sent in the second one's name", async () => {
    await openPage();
    type();
    await expire();
    let stored = /** @type {any} */ ("not asked");
    vi.mocked(api.get).mockImplementationOnce((_, config) => {
      stored = [localStorage.getItem("token"), config.headers.Authorization];
      return Promise.resolve({ data: noam });
    });
    await signInAs(noam);
    expect(stored).toEqual([null, "Bearer t2"]);
  });

  it("the page was closed, and another account signs in later: what the first one kept is gone", async () => {
    const close = await openPage();
    type();
    localStorage.setItem("contact_history", "x");
    await expire();
    close();
    await openPage({ as: noam });
    expect(localStorage.getItem("contact_history")).toBeNull();
    expect(localStorage.getItem("token")).toBe("t1");
  });

  it("another account signs in: the other open tabs are told before its token is there", async () => {
    await openPage();
    type();
    await expire();
    const set = vi.spyOn(Storage.prototype, "setItem");
    await signInAs(noam);
    const order = set.mock.calls.map(([key]) => key).filter((key) => ["token", "mehamakor.signed_out_at"].includes(key));
    set.mockRestore();
    expect(order).toEqual(["mehamakor.signed_out_at", "token"]);
  });

  it("a page waits in another tab, and another account signs in here: what this tab held is gone", async () => {
    await openPage();
    await expire(); // only read here, so no cover
    localStorage.setItem("mehamakor.left_open_by", dana.id);
    server.me = noam;
    server.login.mockResolvedValue({ data: { access_token: "t2" } });
    await act(() => auth.login("noam@example.com", "pw"));
    expect(forgotten).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("who").textContent).toBe("נועם");
    expect(localStorage.getItem("token")).toBe("t2");
  });

  it("the page behind the cover is paused, and goes on for its own person", async () => {
    await openPage();
    type();
    await expire();
    expect(pagePaused()).toBe(true);
    await signInAs(dana);
    expect(pagePaused()).toBe(false);
    await expire();
    fireEvent.click(screen.getByTestId("sign-in-again-leave"));
    expect(pagePaused()).toBe(false);
  });

  it("what appears while the cover is up is behind it too, and comes back after", async () => {
    await openPage();
    type();
    await expire();
    const late = document.body.appendChild(document.createElement("div"));
    await waitFor(() => expect(late).toHaveAttribute("inert"));
    expect(late).toHaveClass("print:hidden");
    await signInAs(dana);
    expect(late).not.toHaveAttribute("inert");
    expect(late).not.toHaveClass("print:hidden");
    late.remove();
  });

  it("leaving drops the words and goes the usual way, to the sign-in page", async () => {
    await openPage();
    type();
    await expire();
    fireEvent.click(screen.getByTestId("sign-in-again-leave"));
    expect(cover()).toBeNull();
    expect(screen.getByText("login page")).toBeInTheDocument();
    expect(forgotten).toHaveBeenCalledTimes(1);
  });

  it("a page she only read goes to the sign-in page as before", async () => {
    await openPage();
    await expire();
    expect(cover()).toBeNull();
    expect(toast.info).toHaveBeenCalledTimes(1);
    expect(screen.getByText("login page")).toBeInTheDocument();
  });

  it("a wrong password says so and keeps the words", async () => {
    await openPage();
    type();
    await expire();
    server.login.mockRejectedValue({ response: { status: 401, data: { detail: "מייל או סיסמה שגויים" } } });
    fireEvent.change(await screen.findByLabelText(/^מייל/), { target: { value: dana.email } });
    fireEvent.change(screen.getByLabelText(/^סיסמה/), { target: { value: "no" } });
    fireEvent.click(screen.getByTestId("again-submit"));
    expect((await screen.findByTestId("again-error")).textContent).toContain("שגוי");
    expect(field().value).toBe("עוגת גבינה");
  });

  it("over an open window: Tab stays in the cover, and Escape and Back close neither", async () => {
    await openPage({ inDialog: true });
    type();
    await expire();
    await screen.findByTestId("again-submit");
    const email = screen.getByLabelText(/^מייל/);
    const leave = screen.getByTestId("sign-in-again-leave");
    email.focus(); // in the middle Tab is the browser's: the window behind must not take it
    expect(fireEvent.keyDown(email, { key: "Tab" })).toBe(true);
    leave.focus(); // the last stop: Tab goes round to the first
    fireEvent.keyDown(leave, { key: "Tab" });
    expect(cover().contains(document.activeElement)).toBe(true);
    expect(leave).not.toHaveFocus();
    fireEvent.keyDown(document.activeElement, { key: "Escape" });
    await act(async () => { // the phone's Back
      const popped = new Promise((done) => window.addEventListener("popstate", done, { once: true }));
      window.history.back();
      await popped;
    });
    expect(closed).not.toHaveBeenCalled();
    expect(cover()).not.toBeNull();
    expect(field().value).toBe("עוגת גבינה");
  });

  it.each([["the same account", dana, "עוגת גבינה"], ["another account", noam, ""]])(
    "%s signs in in another tab", async (_, who, left) => {
      await openPage();
      type();
      await expire();
      server.me = who;
      localStorage.setItem("contact_history", "x");
      localStorage.setItem("token", "t9");
      await act(async () => {
        window.dispatchEvent(new StorageEvent("storage", { key: "token", newValue: "t9" }));
      });
      await waitFor(() => expect(cover()).toBeNull());
      expect(screen.getByTestId("who").textContent).toBe(who.name);
      expect(field().value).toBe(left);
      expect(localStorage.getItem("token")).toBe("t9");
      expect(localStorage.getItem("contact_history")).toBe(who === dana ? "x" : null);
    });

  it("shows a hint of the address, not the address", () => {
    expect(maskedEmail("a@b.co")).toBe("a•••@b.co");
    expect(maskedEmail(undefined)).toBe("");
  });
});
