// MEH-2724 — homepage «המועדפים שלך» strip: the strip itself (0 / 1 / many,
// cap, link) and the favorites-cache read it depends on (newest first, a heart
// removed drops the card, one bad row costs one card, logout clears).
import { contractRow, uuidFor } from "./helpers/contract-row";
import { GetFavoritesUsersMeFavoritesGetResponseItem as FAV } from "@/lib/generated/api.zod";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("next-intl", () => ({
  useTranslations: () => (key) => key,
}));
vi.mock("@/hooks/useScrollAffordance", () => ({
  default: () => ({ scrollRef: { current: null }, canScrollStart: false, canScrollEnd: false }),
  ScrollArrows: () => null,
}));
vi.mock("@/components/BusinessCtaLink", () => ({ default: () => null }));
vi.mock("@/components/FadeInSection", () => ({
  default: ({ children }) => <div>{children}</div>,
}));
vi.mock("@/i18n/navigation", () => ({
  // A business card prefetches on intent (useIntentPrefetch → useRouter).
  useRouter: () => ({ prefetch: () => {} }),
  Link: ({ href, children, ...rest }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  useRouter: () => ({ prefetch: () => {} }),
}));
vi.mock("next/image", () => ({
  // eslint-disable-next-line @next/next/no-img-element
  default: ({ alt, src, onError }) => <img alt={alt} src={src} onError={onError} />,
}));
const apiGet = vi.fn();
const apiDelete = vi.fn();
const { auth } = vi.hoisted(() => ({ auth: { user: null } }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => auth }));
vi.mock("@/lib/api", () => ({ default: { get: (...a) => apiGet(...a), delete: (...a) => apiDelete(...a) } }));

import {
  HomeFavoritesStrip,
  HomeRecentlyViewed,
  FAVORITES_STRIP_MAX,
} from "@/app/[locale]/home/HomeStaticBlocks";
import {
  ensureFavoritesLoaded,
  favoriteIdsAtLoad,
  getFavoriteProducers,
  setFavoritedLocal,
  resetFavoritesCache,
  isFavorited,
  hadFavoritesLastVisit,
} from "@/lib/favorites-cache";

// MEH-1748: rows are parsed with the generated FavoriteOut, so producers are
// contract-valid and ids are real UUIDs; `P(i)` maps the short test names.
const P = (i) => uuidFor(`p${i}`);
// MEH-3080 (22/12): the recent shelf shows only with three or more stored
// views (one or two show nothing), so its cases store three.
const storeRecent = (n = 3) => localStorage.setItem("recently_viewed",
  JSON.stringify(Array.from({ length: n }, (_, i) => ({ id: i + 1, viewedAt: Date.now() - i }))));
const producer = (i) =>
  contractRow(FAV._zod.def.shape.producer, { id: P(i), name: `עסק ${i}`, city: "בנימינה", slug: `biz-${i}`, images: [] });

describe("HomeFavoritesStrip", () => {
  it("0 favorites → renders nothing", () => {
    const { container } = render(<HomeFavoritesStrip items={[]} />);
    expect(container.innerHTML).toBe("");
    expect(screen.queryByTestId("home-favorites-strip")).toBeNull();
  });

  it("1 favorite → one card, heading and the all-favorites link", () => {
    render(<HomeFavoritesStrip items={[producer(1)]} />);
    expect(screen.getAllByTestId("home-favorites-card")).toHaveLength(1);
    expect(screen.getByText("home.favorites_strip.heading")).toBeTruthy();
    const all = screen.getByTestId("home-favorites-all");
    expect(all.getAttribute("href")).toBe("/favorites");
    expect(screen.getAllByTestId("home-favorites-card")[0].getAttribute("href")).toBe("/biz-1");
  });

  it.each([
    [HomeRecentlyViewed, "home-recent-card", "home-recent-card-image"],
    [HomeFavoritesStrip, "home-favorites-card", "home-favorites-card-image"],
  ])("uses photo contrast only while the strip card has its photo", (Strip, cardId, imageId) => {
    const withPhoto = { ...producer(1), images: ["https://example.com/photo.jpg"] };
    const blank = producer(2);
    storeRecent();
    render(<Strip items={[withPhoto, blank, producer(3)]} />);
    const [photoCard] = screen.getAllByTestId(cardId);
    const [photoSurface, blankSurface] = screen.getAllByTestId("card-action-surface");
    expect(photoSurface).toContainElement(photoCard);
    expect(within(photoSurface).getAllByTestId("card-heart")).toHaveLength(1);
    expect(within(blankSurface).getAllByTestId("card-heart")).toHaveLength(1);
    expect(photoSurface).toContainElement(within(photoCard).getByTestId(imageId));
    expect(photoSurface).toHaveAttribute("data-card-photo");
    expect(blankSurface).not.toHaveAttribute("data-card-photo");
    fireEvent.error(within(photoCard).getByRole("img"));
    expect(photoSurface).not.toHaveAttribute("data-card-photo");
    expect(within(photoCard).getByTestId(imageId)).toHaveAttribute("data-business-card-media");
  });

  it.each([
    ["the same three", [1, 2, 3], [1, 2, 3], []],
    ["two of five", [1, 2, 3, 4, 5], [2, 4], [1, 3, 5]],
    ["two of four: two left are no row", [1, 2, 3, 4], [2, 4], []],
    ["none of them", [1, 2, 3], [7], [1, 2, 3]],
    ["one past the ten the favorites row shows", [1, 2, 3], [...Array.from({ length: 10 }, (_, i) => i + 20), 1], [1, 2, 3]],
  ])("«צפית לאחרונה» leaves out what the favorites row shows: %s (Sapir 29/12)", (_what, recent, saved, want) => {
    storeRecent(recent.length);
    render(<HomeRecentlyViewed items={recent.map(producer)} elsewhere={saved.map(P)} />);
    expect(screen.queryAllByTestId("home-recent-card").map((c) => c.getAttribute("href"))).toEqual(want.map((n) => `/biz-${n}`));
    expect(screen.queryAllByText("home.recent.heading")).toHaveLength(want.length ? 1 : 0);
  });

  it.each([false, true])("shares favorites across rails without nesting the heart (delete fails: %s)", async (fails) => {
    const p = producer(1);
    auth.user = { id: "buyer" };
    resetFavoritesCache();
    apiGet.mockResolvedValue({ data: [{ producer_id: p.id, producer: p }] });
    if (fails) apiDelete.mockRejectedValueOnce(new Error("offline"));
    else apiDelete.mockResolvedValueOnce({});
    try {
      storeRecent();
      render(<><HomeFavoritesStrip items={[p]} /><HomeRecentlyViewed items={[p, producer(2), producer(3)]} /></>);
      const [link] = screen.getAllByTestId("home-recent-card");
      // Favorites renders first, then the recent rail: one surface each.
      const [savedSurface, recentSurface] = screen.getAllByTestId("card-action-surface");
      expect(savedSurface).toContainElement(screen.getByTestId("home-favorites-card"));
      expect(recentSurface).toContainElement(link);
      const recentHeart = within(recentSurface).getByTestId("card-heart");
      const savedHeart = within(savedSurface).getByTestId("card-heart");
      expect(link).not.toContainElement(recentHeart);
      expect(link).toHaveAttribute("href", "/biz-1");
      await waitFor(() => expect(recentHeart).toHaveAttribute("aria-pressed", "true"));
      expect(savedHeart).toHaveAttribute("aria-pressed", "true");
      expect(apiGet).toHaveBeenCalledTimes(1);
      fireEvent.click(recentHeart);
      expect(apiDelete).toHaveBeenCalledWith(`/users/me/favorites/${p.id}`);
      expect(savedHeart).toHaveAttribute("aria-pressed", "false");
      expect(recentHeart).toHaveAttribute("aria-pressed", "false");
      // A failed delete rolls both hearts back; a kept one leaves them off.
      const settled = fails ? "true" : "false";
      await waitFor(() => expect(recentHeart).toHaveAttribute("aria-pressed", settled));
      expect(savedHeart).toHaveAttribute("aria-pressed", settled);
    } finally {
      auth.user = null;
      resetFavoritesCache();
      apiGet.mockReset();
      apiDelete.mockReset();
    }
  });

  it("0 favorites + reserve (loading, had favorites) → same-height placeholder, no cards", () => {
    render(<HomeFavoritesStrip items={[]} reserve />);
    const ph = screen.getByTestId("home-favorites-placeholder");
    expect(ph.getAttribute("aria-busy")).toBe("true");
    expect(ph.className).toContain("pt-6 pb-2"); // same section padding as the loaded strip
    expect(screen.queryByTestId("home-favorites-strip")).toBeNull();
    expect(screen.queryAllByTestId("home-favorites-card")).toHaveLength(0);
  });

  // MEH-2743: the server cannot read localStorage, so the placeholder ships
  // hidden and the inline script un-hides it before first paint. Runs the
  // REAL server HTML + script against a real localStorage.
  describe("pre-paint placeholder (server HTML)", () => {
    const paint = () => {
      document.body.innerHTML = renderToString(<HomeFavoritesStrip items={[]} />);
      const script = document.body.querySelector("script");
      expect(script).toBeTruthy();
      const section = script.previousElementSibling;
      // document.currentScript is null for an eval — pass the script element in.
      new Function("document", script.textContent)({ currentScript: script });
      return section;
    };
    beforeEach(() => localStorage.clear());
    afterEach(() => {
      document.body.innerHTML = "";
      localStorage.clear();
    });

    it("server HTML: placeholder hidden by default", () => {
      localStorage.clear();
      const section = paint();
      expect(section.dataset.testid).toBe("home-favorites-placeholder");
      expect(section.hidden).toBe(true);
    });

    it("token + hint → script un-hides it before paint", () => {
      localStorage.setItem("token", "t");
      localStorage.setItem("fav_strip_hint", "1");
      expect(paint().hidden).toBe(false);
    });

    it("hint without a session token → stays hidden", () => {
      localStorage.setItem("fav_strip_hint", "1");
      expect(paint().hidden).toBe(true);
    });

    it("the hint key the script reads is the one the cache writes", async () => {
      localStorage.setItem("token", "t");
      apiGet.mockResolvedValueOnce({ data: [{ producer_id: P(1), producer: producer(1), created_at: "2026-11-01T10:00:00Z" }] });
      resetFavoritesCache();
      await ensureFavoritesLoaded();
      expect(paint().hidden).toBe(false);
      resetFavoritesCache();
    });
  });

  it("items arrive → the real strip replaces the placeholder", () => {
    render(<HomeFavoritesStrip items={[producer(1)]} reserve />);
    expect(screen.queryByTestId("home-favorites-placeholder")).toBeNull();
    expect(screen.getAllByTestId("home-favorites-card")).toHaveLength(1);
  });

  it("many favorites → capped at FAVORITES_STRIP_MAX, in the given order", () => {
    const items = Array.from({ length: FAVORITES_STRIP_MAX + 3 }, (_, i) => producer(i));
    render(<HomeFavoritesStrip items={items} />);
    const cards = screen.getAllByTestId("home-favorites-card");
    expect(cards).toHaveLength(FAVORITES_STRIP_MAX);
    expect(cards[0].textContent).toContain("עסק 0");
  });
});

describe("favorites-cache → getFavoriteProducers", () => {
  beforeEach(() => {
    resetFavoritesCache();
    apiGet.mockReset();
  });

  const row = (i, created_at) => ({ producer_id: P(i), producer: producer(i), created_at });

  it("newest saved first, skips a malformed row, drops an un-hearted one", async () => {
    apiGet.mockResolvedValue({
      data: [
        row(1, "2026-11-01T10:00:00"),
        row(2, "2026-11-05T10:00:00"),
        { producer_id: P(9), producer: { id: P(9) }, created_at: "2026-11-06T10:00:00" }, // no name
        row(3, "2026-11-03T10:00:00"),
      ],
    });
    await ensureFavoritesLoaded();
    expect(getFavoriteProducers().map((p) => p.id)).toEqual([P(2), P(3), P(1)]);

    setFavoritedLocal(P(3), false);
    expect(getFavoriteProducers().map((p) => p.id)).toEqual([P(2), P(1)]);
  });

  it("the ids the recent row leaves out hold from the first load, and go at logout", async () => {
    expect(favoriteIdsAtLoad()).toEqual([]);
    apiGet.mockResolvedValue({ data: [row(1, "2026-11-01T10:00:00Z")] });
    await ensureFavoritesLoaded();
    expect(favoriteIdsAtLoad()).toEqual([P(1)]);
    // A heart on a recent card must not take the card from under the finger.
    apiGet.mockResolvedValue({ data: [1, 2].map((n) => row(n, "2026-11-01T10:00:00Z")) });
    setFavoritedLocal(P(2), true);
    await waitFor(() => expect(getFavoriteProducers()).toHaveLength(2));
    expect(favoriteIdsAtLoad()).toEqual([P(1)]);
    resetFavoritesCache();
    expect(favoriteIdsAtLoad()).toEqual([]);
  });

  it("a heart added after the load re-reads the list, so the new card appears", async () => {
    apiGet.mockResolvedValueOnce({ data: [row(1, "2026-11-01T10:00:00")] });
    await ensureFavoritesLoaded();
    apiGet.mockResolvedValueOnce({
      data: [row(1, "2026-11-01T10:00:00"), row(4, "2026-11-06T10:00:00")],
    });
    setFavoritedLocal(P(4), true);
    await vi.waitFor(() => expect(getFavoriteProducers().map((p) => p.id)).toEqual([P(4), P(1)]));
    expect(apiGet).toHaveBeenCalledTimes(2);
  });

  it("GET served before the POST commits → retries until the new card appears", async () => {
    vi.useFakeTimers();
    try {
      apiGet.mockResolvedValueOnce({ data: [row(1, "2026-11-01T10:00:00")] });
      await ensureFavoritesLoaded();
      // First refresh still sees the old list (POST not committed yet).
      apiGet.mockResolvedValueOnce({ data: [row(1, "2026-11-01T10:00:00")] });
      apiGet.mockResolvedValueOnce({
        data: [row(1, "2026-11-01T10:00:00"), row(5, "2026-11-06T11:00:00")],
      });
      setFavoritedLocal(P(5), true);
      await vi.advanceTimersByTimeAsync(2000);
      expect(getFavoriteProducers().map((p) => p.id)).toEqual([P(5), P(1)]);
      expect(apiGet).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a refresh in flight at logout does not write the old user's rows", async () => {
    apiGet.mockResolvedValueOnce({ data: [row(1, "2026-11-01T10:00:00")] });
    await ensureFavoritesLoaded();
    let release;
    apiGet.mockReturnValueOnce(new Promise((r) => { release = r; }));
    setFavoritedLocal(P(6), true);
    resetFavoritesCache();
    release({ data: [row(1, "2026-11-01T10:00:00"), row(6, "2026-11-06T10:00:00")] });
    await new Promise((r) => setTimeout(r, 0));
    setFavoritedLocal(P(1), true); // new session's heart, rows must be empty
    expect(getFavoriteProducers()).toEqual([]);
  });

  it("logout during the INITIAL load → its late response is dropped", async () => {
    let release;
    apiGet.mockReturnValueOnce(new Promise((r) => { release = r; }));
    const p = ensureFavoritesLoaded();
    resetFavoritesCache();
    release({ data: [row(1, "2026-11-01T10:00:00")] });
    await p;
    expect(isFavorited(P(1))).toBe(false);
    expect(getFavoriteProducers()).toEqual([]);
  });

  it("heart tapped during the initial load survives the load", async () => {
    let release;
    apiGet.mockReturnValueOnce(new Promise((r) => { release = r; }));
    // The refresh for the mid-load heart, now committed server-side.
    apiGet.mockResolvedValueOnce({
      data: [row(1, "2026-11-01T10:00:00"), row(2, "2026-11-02T10:00:00"), row(7, "2026-11-06T10:00:00")],
    });
    const p = ensureFavoritesLoaded();
    setFavoritedLocal(P(7), true); // added mid-load
    setFavoritedLocal(P(2), false); // removed mid-load
    release({ data: [row(1, "2026-11-01T10:00:00"), row(2, "2026-11-02T10:00:00")] });
    await p;
    expect(isFavorited(P(7))).toBe(true);
    expect(isFavorited(P(2))).toBe(false);
    await vi.waitFor(() => expect(getFavoriteProducers().map((x) => x.id)).toEqual([P(7), P(1)]));
  });

  it("a favorite whose row fails validation does not trigger refresh retries", async () => {
    vi.useFakeTimers();
    try {
      const bad = { producer_id: P(9), producer: { id: P(9) }, created_at: "2026-11-06T10:00:00" };
      apiGet.mockResolvedValueOnce({ data: [row(1, "2026-11-01T10:00:00"), bad] });
      await ensureFavoritesLoaded();
      // A new heart: one refresh finds its row; the bad p9 must not keep it retrying.
      apiGet.mockResolvedValue({ data: [row(1, "2026-11-01T10:00:00"), bad, row(4, "2026-11-06T11:00:00")] });
      setFavoritedLocal(P(4), true);
      await vi.advanceTimersByTimeAsync(10000);
      expect(getFavoriteProducers().map((p) => p.id)).toEqual([P(4), P(1)]);
      expect(apiGet).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("sorts by instant, not by string (mixed UTC offsets)", async () => {
    apiGet.mockResolvedValue({
      data: [
        row(1, "2026-11-06T09:30:00Z"), // 11:30 Israel — newer
        row(2, "2026-11-06T11:00:00+02:00"), // 09:00 UTC — older, but larger as text
      ],
    });
    await ensureFavoritesLoaded();
    expect(getFavoriteProducers().map((p) => p.id)).toEqual([P(1), P(2)]);
  });

  it("strip hint: set after a load with favorites, cleared on logout", async () => {
    localStorage.setItem("token", "t"); // a signed-in load always has a stored session (MEH-3858)
    apiGet.mockResolvedValue({ data: [row(1, "2026-11-01T10:00:00")] });
    await ensureFavoritesLoaded();
    expect(hadFavoritesLastVisit()).toBe(true);
    resetFavoritesCache();
    expect(hadFavoritesLastVisit()).toBe(false);
  });

  it("strip hint: un-hearting the last favorite clears it", async () => {
    apiGet.mockResolvedValue({ data: [row(1, "2026-11-01T10:00:00")] });
    await ensureFavoritesLoaded();
    setFavoritedLocal(P(1), false);
    expect(hadFavoritesLastVisit()).toBe(false);
  });

  it("logout (reset) clears the rows", async () => {
    apiGet.mockResolvedValue({ data: [row(1, "2026-11-01T10:00:00")] });
    await ensureFavoritesLoaded();
    expect(getFavoriteProducers()).toHaveLength(1);
    resetFavoritesCache();
    expect(getFavoriteProducers()).toHaveLength(0);
  });

  it("request fails → empty, no throw", async () => {
    apiGet.mockRejectedValue(new Error("500"));
    await ensureFavoritesLoaded();
    expect(getFavoriteProducers()).toEqual([]);
  });
});
