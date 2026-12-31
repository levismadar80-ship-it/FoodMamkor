/**
 * MEH-2714 — useHomePage restores the reader's scroll / grid size only on a
 * history return, and only when the browser's own restore fell short.
 * MEH-3983 — and before the first paint: no animation frame may pass between
 * the mount and the corrected position (a frame there is the "flash" on Back).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { StrictMode } from "react";
import { renderHook, act } from "@testing-library/react";

let historyReturn = false;
vi.mock("@/lib/route-memory", async (importOriginal) => ({
  ...(await importOriginal()),
  consumeHistoryReturn: () => historyReturn,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => "/" }));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("next-intl", () => ({ useTranslations: () => (k) => k, useLocale: () => "he" }));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
import { trackEvent } from "@/lib/analytics";
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/lib/use-user-city", () => ({
  readUserCity: () => null,
  useUserCity: () => ({ setCity: vi.fn() }),
  useUserCityInRender: () => null,
}));
vi.mock("@/lib/recently-viewed", async (importOriginal) => ({
  ...(await importOriginal()), getRecentlyViewedIds: () => [] }));
vi.mock("@/lib/friday-mode", () => ({ isFridayMode: () => false }));
vi.mock("@/lib/featured-producer", () => ({ selectFeaturedProducer: () => null }));
vi.mock("@/lib/toast", () => ({ showToast: { info: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/user-location", () => ({ getUserLocation: () => null, setUserLocation: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(() => Promise.resolve({ data: [] })) } }));

import { useHomePage, LOAD_MORE_CAP } from "@/lib/use-home-page";

// MEH-3080: the grid opens on 12 and grows once to 24 (lib/home-feed-budget.js).
const FIRST_PAGE = LOAD_MORE_CAP / 2;

const producers = Array.from({ length: LOAD_MORE_CAP + 4 }, (_, i) => ({ id: `p${i}` }));
const flushFrames = () => act(() => new Promise((r) => setTimeout(r, 50)));

let scrollToSpy;
beforeEach(() => {
  window.history.replaceState(null, "", "/");
  window.sessionStorage.clear();
  window.sessionStorage.setItem("home_scroll_y", "1500");
  window.sessionStorage.setItem("home_visible_count", String(LOAD_MORE_CAP));
  scrollToSpy = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  vi.mocked(trackEvent).mockClear();
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => setTimeout(cb, 0));
});
afterEach(() => vi.restoreAllMocks());

function setScrollY(y) {
  Object.defineProperty(window, "scrollY", { value: y, configurable: true });
}

describe("useHomePage back-navigation restore (MEH-2714)", () => {
  it("a link arrival (logo) ignores the stash: no scroll, first page of cards", async () => {
    historyReturn = false;
    setScrollY(0);
    const { result } = renderHook(() => useHomePage({ initialProducers: producers, initialCategories: [] }));
    await flushFrames();
    expect(scrollToSpy).not.toHaveBeenCalled();
    expect(trackEvent).not.toHaveBeenCalledWith("list_restore_scroll", expect.anything());
    expect(result.current.visibleCount).toBe(FIRST_PAGE);
  });

  it("a history return whose native restore fell short is corrected to the stash", async () => {
    historyReturn = true;
    setScrollY(400); // > 120px away from 1500
    const { result } = renderHook(() => useHomePage({ initialProducers: producers, initialCategories: [] }));
    await flushFrames();
    expect(scrollToSpy).toHaveBeenCalledWith(0, 1500);
    expect(result.current.visibleCount).toBe(LOAD_MORE_CAP);
  });

  it("a history return is restored before the first paint — no animation frame needed (MEH-3983)", () => {
    historyReturn = true;
    setScrollY(400);
    // A frame that never comes: whatever waits for one stays undone.
    vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 0);
    const { result } = renderHook(() => useHomePage({ initialProducers: producers, initialCategories: [] }));
    // No flush: renderHook returns after the layout effects of the mount commit.
    expect(scrollToSpy).toHaveBeenCalledWith(0, 1500);
    expect(scrollToSpy).toHaveBeenCalledTimes(1);
    // MEH-4167: the scroll from code is counted (WebKit 253171 risk on iOS).
    expect(trackEvent).toHaveBeenCalledWith("list_restore_scroll", { list: "home", delta_px: 1100 });
    expect(result.current.visibleCount).toBe(LOAD_MORE_CAP);
  });

  it("StrictMode's second mount keeps the stashed target, not the first page it just wrote (MEH-3983)", () => {
    historyReturn = true;
    setScrollY(400);
    vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 0);
    const { result } = renderHook(() => useHomePage({ initialProducers: producers, initialCategories: [] }), {
      wrapper: StrictMode,
    });
    expect(scrollToSpy).toHaveBeenCalledWith(0, 1500);
    expect(result.current.visibleCount).toBe(LOAD_MORE_CAP);
  });

  it("a history return the browser already restored is left alone", async () => {
    historyReturn = true;
    setScrollY(1499); // within a single CSS pixel
    renderHook(() => useHomePage({ initialProducers: producers, initialCategories: [] }));
    await flushFrames();
    expect(scrollToSpy).not.toHaveBeenCalled();
  });

  it("stashes the position on a link click, not on any other click", async () => {
    historyReturn = false;
    renderHook(() => useHomePage({ initialProducers: producers, initialCategories: [] }));
    const button = document.createElement("button");
    const link = document.createElement("a");
    link.setAttribute("href", "/meshek-barak");
    button.textContent = "מסננים";
    link.textContent = "משק ברק";
    link.addEventListener("click", (e) => e.preventDefault());
    document.body.append(button, link);
    setScrollY(900);
    act(() => button.click());
    expect(window.sessionStorage.getItem("home_scroll_y")).toBe("1500");
    act(() => link.click());
    expect(window.sessionStorage.getItem("home_scroll_y")).toBe("900");
  });
});
