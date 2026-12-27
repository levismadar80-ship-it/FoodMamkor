/**
 * MEH-4785: a guest's saved businesses. The store, the heart, the move to the
 * account and the /favorites page run for real; only the API, the session and
 * the toast are stand-ins.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import he from "@/messages/he.json";

const { auth, api, toast } = vi.hoisted(() => ({
  auth: { user: null, loading: false, authUnreachable: false },
  api: { get: vi.fn(), post: vi.fn(), delete: vi.fn() },
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
const lookup = (key) => key.split(".").reduce((o, k) => o?.[k], he);
vi.mock("next-intl", () => ({
  useTranslations: (ns) => {
    const t = (key) => lookup(ns ? `${ns}.${key}` : key) ?? key;
    t.rich = t;
    t.raw = t;
    return t;
  },
  useLocale: () => "he",
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/i18n/navigation", async () => ({
  Link: (await import("next/link")).default,
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/",
}));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => auth }));
vi.mock("@/lib/api", () => ({ default: api }));
vi.mock("@/lib/toast", () => ({ showToast: toast, dismissToast: vi.fn() }));
vi.mock("@/components/LoginPromptModal", async () => {
  const { default: Button } = await import("@/components/ui/Button");
  return { default: ({ open, onClose }) => (open ? <div role="dialog"><Button onClick={onClose}>close</Button></div> : null) };
});
vi.mock("@/components/ProducerCard", async () => {
  const { default: CardHeart } = await import("@/components/CardHeart");
  return { default: ({ producer }) => <div data-testid="producer-card">{producer.name}<CardHeart producer={producer} /></div> };
});

import CardHeart from "@/components/CardHeart";
import FavoriteButton from "@/components/FavoriteButton";
import FavoritesClient from "@/app/[locale]/favorites/FavoritesClient";
import {
  GUEST_FAVORITES_KEY,
  GUEST_FAVORITES_MAX,
  addGuestFavorite,
  forgetGuestFavorites,
  getGuestFavoriteIds,
} from "@/lib/guest-favorites";
import { readPendingAction } from "@/lib/post-login-action";
import { mergeGuestFavorites } from "@/lib/guest-favorites-merge";
import { ensureFavoritesLoaded, isFavorited, resetFavoritesCache } from "@/lib/favorites-cache";

const T = he.favorites;
const SIGN_IN = he.modals.login_prompt.login_cta;
const ME = { id: "u1", producer_id: null };
const fail = (status) => Promise.reject({ response: status ? { status } : undefined });
const accountCalls = () =>
  [...api.get.mock.calls, ...api.post.mock.calls, ...api.delete.mock.calls].filter(([u]) => u.startsWith("/users/me"));
const posted = () => api.post.mock.calls.map(([u]) => u.split("/").pop());

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  resetFavoritesCache();
  Object.assign(auth, { user: null, loading: false, authUnreachable: false });
  api.get.mockImplementation((url) =>
    Promise.resolve({ data: url.startsWith("/producers/") ? { id: url.split("/").pop(), name: `עסק ${url.split("/").pop()}` } : [] }));
  api.post.mockResolvedValue({ data: {} });
  api.delete.mockResolvedValue({ data: {} });
});
afterEach(() => vi.restoreAllMocks());

describe("the browser list", () => {
  it("keeps newest first, without doubles, and ignores a broken value", () => {
    addGuestFavorite("a");
    addGuestFavorite("b");
    addGuestFavorite("a");
    expect(getGuestFavoriteIds()).toEqual(["a", "b"]);
    localStorage.setItem(GUEST_FAVORITES_KEY, '[1,"ok",null,"../x"]');
    expect(getGuestFavoriteIds()).toEqual(["ok"]);
    localStorage.setItem(GUEST_FAVORITES_KEY, "{oops");
    expect(getGuestFavoriteIds()).toEqual([]);
  });

  it("a full list refuses a new save instead of dropping an old one", () => {
    for (let i = 0; i < GUEST_FAVORITES_MAX; i += 1) expect(addGuestFavorite(`b${i}`)).toBe(true);
    expect(addGuestFavorite("one-more")).toBe(false);
    expect(getGuestFavoriteIds()).toHaveLength(GUEST_FAVORITES_MAX);
    expect(getGuestFavoriteIds()).toContain("b0");
  });
});

describe.each([
  ["card", (id) => <CardHeart producer={{ id }} />],
  ["business page", (id) => <FavoriteButton producerId={id} onFavorited={() => { throw new Error("needs an account"); }} />],
])("a guest's heart on the %s", (_name, heart) => {
  const press = () => fireEvent.click(screen.getByRole("button"));

  it("fills, stays filled after a remount, empties again, and never calls the account API", () => {
    const { unmount } = render(heart("a"));
    expect(screen.getByRole("button")).toHaveAttribute("aria-pressed", "false");
    press();
    expect(screen.getByRole("button")).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(toast.success).toHaveBeenLastCalledWith(T.button.saved_toast,
      expect.objectContaining({ action: { label: T.button.see_list, href: "/favorites" } }));
    unmount();
    render(heart("a"));
    expect(screen.getByRole("button")).toHaveAttribute("aria-pressed", "true");
    press();
    expect(screen.getByRole("button")).toHaveAttribute("aria-pressed", "false");
    expect(getGuestFavoriteIds()).toEqual([]);
    expect(accountCalls()).toEqual([]);
  });

  it("blocked storage opens the sign-in prompt and claims no save", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    render(heart("a"));
    press();
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.getAllByRole("button")[0]).toHaveAttribute("aria-pressed", "false");
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("the third save suggests signing in, once", () => {
    addGuestFavorite("x");
    addGuestFavorite("y");
    render(heart("a"));
    press();
    expect(toast.success).toHaveBeenLastCalledWith(T.guest.sign_in_hint,
      expect.objectContaining({ action: { label: SIGN_IN, href: expect.stringContaining("/login") } }));
    press();
    press();
    expect(toast.success).toHaveBeenLastCalledWith(T.button.saved_toast, expect.anything());
  });
});

describe("moving to the account", () => {
  it("a full browser list: the tapped business is saved after signing in, and dropped when the dialog is closed", async () => {
    for (let i = 0; i < GUEST_FAVORITES_MAX; i += 1) addGuestFavorite(`b${i}`);
    render(<CardHeart producer={{ id: "extra" }} />);
    fireEvent.click(screen.getByTestId("card-heart"));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    fireEvent.click(screen.getByText("close"));
    expect(readPendingAction()).toBeNull();
    fireEvent.click(screen.getByTestId("card-heart"));
    expect((await mergeGuestFavorites(ME)).moved).toBe(GUEST_FAVORITES_MAX + 1);
    expect(posted().at(-1)).toBe("extra");
    expect(readPendingAction()).toBeNull();
  });

  it("sends every save, oldest first, and empties the browser", async () => {
    ["a", "b", "c"].forEach(addGuestFavorite);
    expect(await mergeGuestFavorites(ME)).toEqual({ moved: 3, kept: 0 });
    expect(posted()).toEqual(["a", "b", "c"]);
    expect(getGuestFavoriteIds()).toEqual([]);
  });

  it("keeps a save the network lost, drops a business that left the site", async () => {
    ["ok", "lost", "busy", "left"].forEach(addGuestFavorite);
    api.post.mockImplementation((url) =>
      url.endsWith("lost") ? fail() : url.endsWith("busy") ? fail(429) : url.endsWith("left") ? fail(404) : Promise.resolve({ data: {} }));
    expect(await mergeGuestFavorites(ME)).toEqual({ moved: 1, kept: 2 });
    expect(getGuestFavoriteIds()).toEqual(["busy", "lost"]);
    expect(isFavorited("lost")).toBe(false);
  });

  it("a failed save leaves the heart full when the account already had the business", async () => {
    addGuestFavorite("had");
    api.get.mockResolvedValue({ data: [{ producer_id: "had" }] });
    api.post.mockImplementation(() => fail(429));
    await mergeGuestFavorites(ME);
    expect(isFavorited("had")).toBe(true);
  });

  it("un-hearted while its save is on the way: the removal is sent again after it", async () => {
    addGuestFavorite("a");
    api.post.mockImplementation(async () => { forgetGuestFavorites(["a"]); return { data: {} }; });
    expect(await mergeGuestFavorites(ME)).toEqual({ moved: 0, kept: 0 });
    expect(api.delete).toHaveBeenCalledWith("/users/me/favorites/a");
  });

  it("a save made in another tab during the move survives", async () => {
    addGuestFavorite("a");
    api.post.mockImplementation(async () => {
      localStorage.setItem(GUEST_FAVORITES_KEY, JSON.stringify(["late", "a"]));
      return { data: {} };
    });
    await mergeGuestFavorites(ME);
    expect(getGuestFavoriteIds()).toEqual(["late"]);
  });

  it("two callers make one move", async () => {
    addGuestFavorite("a");
    await Promise.all([mergeGuestFavorites(ME), mergeGuestFavorites(ME)]);
    expect(posted()).toEqual(["a"]);
  });

  it("hearts stay filled when the account list was read before the saves landed", async () => {
    addGuestFavorite("a");
    let answerList;
    api.get.mockImplementationOnce(() => new Promise((r) => { answerList = r; }));
    const loaded = ensureFavoritesLoaded();
    const merged = mergeGuestFavorites(ME);
    expect(isFavorited("a")).toBe(true);
    answerList({ data: [] });
    await loaded;
    expect(isFavorited("a")).toBe(true);
    await merged;
    expect(isFavorited("a")).toBe(true);
    expect(api.get.mock.calls.length).toBeLessThanOrEqual(3);
  });

  it("signing out mid-way stops it: the rest never reaches the next account", async () => {
    ["1", "2", "3", "4", "5", "6"].forEach(addGuestFavorite);
    api.post.mockImplementation(async () => { resetFavoritesCache(); return { data: {} }; });
    expect(await mergeGuestFavorites(ME)).toEqual({ moved: 0, kept: 0 });
    expect(posted()).toEqual(["1", "2", "3", "4"]);
    expect(api.delete).not.toHaveBeenCalled();
  });

  it("an owner's own business is not saved to her account", async () => {
    ["mine", "a"].forEach(addGuestFavorite);
    await mergeGuestFavorites({ id: "u1", producer_id: "mine" });
    expect(posted()).toEqual(["a"]);
  });

  it("signed out, nothing moves", async () => {
    addGuestFavorite("a");
    expect(await mergeGuestFavorites(null)).toEqual({ moved: 0, kept: 0 });
    expect(api.post).not.toHaveBeenCalled();
  });
});

describe("/favorites signed out", () => {
  it("nothing saved: the empty state, and a way in for someone with an account", () => {
    render(<FavoritesClient />);
    expect(screen.getByText(T.empty_title)).toBeInTheDocument();
    expect(screen.getByText(T.guest.have_account)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: SIGN_IN })).toHaveAttribute("href", expect.stringContaining("/login"));
    // The businesses under the empty state are public; nothing asks for an account.
    expect(accountCalls()).toEqual([]);
  });

  it.each([[1], [3]])("%i saved: the cards, no bell, no account call; an emptied heart takes its card away", async (n) => {
    for (let i = 0; i < n; i += 1) addGuestFavorite(`b${i}`);
    render(<FavoritesClient />);
    expect(await screen.findAllByTestId("producer-card")).toHaveLength(n);
    expect(screen.getByText(T.guest.kept_here)).toBeInTheDocument();
    expect(screen.queryByTestId("favorites-bell")).toBeNull();
    fireEvent.click(screen.getAllByTestId("card-heart")[0]);
    await waitFor(() => expect(screen.queryAllByTestId("producer-card")).toHaveLength(n - 1));
    expect(accountCalls()).toEqual([]);
  });

  it("one slow read does not hold the other cards; an emptied heart leaves focus on the page", async () => {
    ["slow", "fast"].forEach(addGuestFavorite);
    api.get.mockImplementation((url) =>
      url.endsWith("slow") ? new Promise(() => {}) : Promise.resolve({ data: { id: "fast", name: "עסק fast" } }));
    render(<FavoritesClient />);
    expect(await screen.findAllByTestId("producer-card")).toHaveLength(1);
    const heartButton = screen.getByTestId("card-heart");
    heartButton.focus();
    fireEvent.click(heartButton);
    expect(screen.queryByTestId("producer-card")).toBeNull();
    expect(screen.getByTestId("guest-favorites")).toHaveFocus();
  });

  it("a business that left the site is dropped; a failed read keeps its place and offers a retry", async () => {
    ["good", "left", "flaky"].forEach(addGuestFavorite);
    api.get.mockImplementation((url) =>
      url.endsWith("left") ? fail(404) : url.endsWith("flaky") ? fail(500) : Promise.resolve({ data: { id: "good", name: "טוב" } }));
    render(<FavoritesClient />);
    expect(await screen.findByTestId("guest-favorites-error")).toBeInTheDocument();
    expect(screen.getAllByTestId("producer-card")).toHaveLength(1);
    expect(getGuestFavoriteIds()).toEqual(["flaky", "good"]);
    api.get.mockResolvedValue({ data: { id: "flaky", name: "חזר" } });
    fireEvent.click(screen.getByRole("button", { name: he.error.retry }));
    await waitFor(() => expect(screen.getAllByTestId("producer-card")).toHaveLength(2));
    expect(screen.queryByTestId("guest-favorites-error")).toBeNull();
  });

  it("a session the server could not confirm shows a retry, not an empty guest list", () => {
    auth.authUnreachable = true;
    render(<FavoritesClient />);
    expect(screen.queryByTestId("guest-favorites")).toBeNull();
    expect(screen.getByTestId("auth-unreachable")).toBeInTheDocument();
  });

  it("signed in: the account list is read only after the guest saves reached it", async () => {
    addGuestFavorite("a");
    auth.user = ME;
    let accept;
    api.post.mockImplementation(() => new Promise((r) => { accept = r; }));
    render(<FavoritesClient />);
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    const before = api.get.mock.calls.filter(([u]) => u === "/users/me/favorites").length;
    await act(async () => accept({ data: {} }));
    await waitFor(() =>
      expect(api.get.mock.calls.filter(([u]) => u === "/users/me/favorites").length).toBeGreaterThan(before));
    expect(getGuestFavoriteIds()).toEqual([]);
  });
});
