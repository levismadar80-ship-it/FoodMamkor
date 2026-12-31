/**
 * MEH-3887 — the home filter gate.
 *
 * 1. The inline script (lib/home-filter-gate-inline.js) and the hook's own
 *    reader (readHomeUrl via homeUrlIsDefaultFeed, lib/use-home-page.js) agree
 *    on every URL: the script flags exactly the loads the browser fetches a
 *    filtered list for. If they disagreed, a flagged default load would hold
 *    the skeleton until the cap, or an unflagged filtered load would swap.
 * 2. The hook keeps the flag through the filtered load and drops it in the
 *    commit that ends it; an unflagged load drops it at once.
 * 3. The failsafe: no app (no window.__revealReady) → the flag goes after the
 *    timeout and the server's list shows.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { useLayoutEffect } from "react";
import { render, renderHook } from "@testing-library/react";

vi.mock("@/lib/route-memory", async (importOriginal) => ({
  ...(await importOriginal()),
  consumeHistoryReturn: () => false,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => "/" }));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("next-intl", () => ({ useTranslations: () => (k) => k, useLocale: () => "he" }));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(() => Promise.resolve({ data: [] })) } }));

import { HOME_FILTER_GATE_ATTR, HOME_FILTER_READY_ATTR, HOME_FILTER_GATE_SCRIPT, scriptJson } from "@/lib/home-filter-gate-inline";
import { useHomeFilterGate, HOME_FILTER_GATE_CAP_MS } from "@/lib/use-home-filter-gate";
import { NEAR_ME_KEY, NEAR_ME_MAX_AGE_MS, rememberedNearMe } from "@/lib/home-near-me";
import { STORAGE_KEY as USER_LOCATION_KEY } from "@/lib/user-location";
import { homeUrlIsDefaultFeed } from "@/lib/use-home-page";
import { CHIPS_CONFIG } from "@/lib/producer-filters";
import { homeParamFor } from "@/lib/filter-taxonomy";
import { REVEAL_GATE_TIMEOUT_MS } from "@/lib/reveal-gate-inline";

const html = document.documentElement;
const flagged = () => html.hasAttribute(HOME_FILTER_GATE_ATTR);
const runAt = (search) => {
  window.history.replaceState(null, "", `/${search}`);
  html.removeAttribute(HOME_FILTER_GATE_ATTR);
  html.removeAttribute(HOME_FILTER_READY_ATTR);
  html.removeAttribute("data-home-city-filtered");
  new Function(HOME_FILTER_GATE_SCRIPT)();
  return flagged();
};

afterEach(() => {
  html.removeAttribute(HOME_FILTER_GATE_ATTR);
  html.removeAttribute(HOME_FILTER_READY_ATTR);
  html.removeAttribute("data-home-city-filtered");
  delete window.__revealReady;
  window.localStorage.clear();
  vi.useRealTimers();
  window.history.replaceState(null, "", "/");
});

describe("inline gate ↔ readHomeUrl parity", () => {
  const chipParams = [...new Set(CHIPS_CONFIG.flatMap(({ key }) => [key, homeParamFor(key)]))];
  const urls = [
    "",
    "?city=%D7%97%D7%99%D7%A4%D7%94",
    "?category=bakery",
    "?city=",
    "?day=%D7%A9%D7%99%D7%A9%D7%99", // a day without a city is not a filter
    "?utm_source=instagram&fbclid=x", // outreach links are default loads
    "?from=map",
    "?has_delivery=1&pickup_points=1",
    "?has_delivery=true&pickup_points=true",
    "?delivery=1&pickup_points=1",
    ...chipParams.flatMap((p) => [`?${p}=1`, `?${p}=0`, `?${p}=true`]),
  ];
  it.each(urls)("%s", (search) => {
    const scriptSays = runAt(search);
    expect(scriptSays).toBe(!homeUrlIsDefaultFeed());
  expect(html.hasAttribute("data-home-city-filtered")).toBe(new URLSearchParams(search).has("city") && Boolean(new URLSearchParams(search).get("city")));
  });

  it("control: the list covers both answers", () => {
    const answers = new Set(urls.map(runAt));
    expect(answers).toEqual(new Set([true, false]));
  });
});

describe("inline gate ↔ rememberedNearMe parity", () => {
  const FIX = JSON.stringify({ lat: 32.8, lng: 35 });
  const HOUR = 3_600_000;
  it.each([
    ["a mark from an hour ago and a fix", () => String(Date.now() - HOUR), FIX, true],
    ["a mark older than a week", () => String(Date.now() - NEAR_ME_MAX_AGE_MS - HOUR), FIX, false],
    ["no mark", () => null, FIX, false],
    ["a mark that is not a time", () => "yes", FIX, false],
    ["a mark with no end", () => "Infinity", FIX, false],
    ["a mark and no fix", () => String(Date.now()), null, false],
    ["a mark and a broken fix", () => String(Date.now()), "{", false],
    ["a mark and a fix without numbers", () => String(Date.now()), '{"lat":"32"}', false],
  ])("%s", (_name, mark, fix, near) => {
    const at = mark();
    if (at !== null) window.localStorage.setItem(NEAR_ME_KEY, at);
    if (fix !== null) window.localStorage.setItem(USER_LOCATION_KEY, fix);
    expect(runAt("")).toBe(near);
    // The place chip's row is held for her, as for a city in the URL.
    expect(html.hasAttribute("data-home-city-filtered")).toBe(near);
    expect(rememberedNearMe() !== null).toBe(near);
  });
});

describe("useHomeFilterGate", () => {
  it("flagged: holds through the filtered load, drops in the commit that ends it", () => {
    html.setAttribute(HOME_FILTER_GATE_ATTR, "");
    const { rerender } = renderHook(({ loading }) => useHomeFilterGate(loading), {
      initialProps: { loading: false }, // server data: not loading at hydration
    });
    expect(flagged()).toBe(true);
    rerender({ loading: true });
    expect(flagged()).toBe(true);
    rerender({ loading: false });
    expect(flagged()).toBe(false);
    expect(html.hasAttribute(HOME_FILTER_READY_ATTR)).toBe(true);
    expect(html.hasAttribute("data-home-city-filtered")).toBe(false);
  });

  it("a card's layout effect in that commit already sees the list shown", () => {
    html.setAttribute(HOME_FILTER_GATE_ATTR, "");
    const seen = [];
    function Card() {
      useLayoutEffect(() => { seen.push(flagged()); });
      return null;
    }
    function Home({ loading }) {
      useHomeFilterGate(loading);
      return loading ? null : <Card />;
    }
    const { rerender } = render(<Home loading />);
    rerender(<Home loading={false} />);
    expect(seen).toEqual([false]);
  });

  it("flagged but not loading yet stays held; an unflagged page has nothing to hold", () => {
    renderHook(() => useHomeFilterGate(false));
    expect(flagged()).toBe(false);
  });

  it("a load that never ends still shows the page after the cap", () => {
    vi.useFakeTimers();
    html.setAttribute(HOME_FILTER_GATE_ATTR, "");
    renderHook(() => useHomeFilterGate(true));
    expect(flagged()).toBe(true);
    vi.advanceTimersByTime(HOME_FILTER_GATE_CAP_MS + 1);
    expect(flagged()).toBe(false);
    expect(html.hasAttribute(HOME_FILTER_READY_ATTR), "a list that comes later keeps one screen, so nothing under it jumps").toBe(true);
    expect(html.hasAttribute("data-home-city-filtered")).toBe(false);
  });
});

describe("failsafe when the app never runs", () => {
  it("drops the flag after the reveal timeout unless the app said it runs", () => {
    vi.useFakeTimers();
    expect(runAt("?city=x")).toBe(true);
    vi.advanceTimersByTime(REVEAL_GATE_TIMEOUT_MS + 1);
    expect(flagged()).toBe(false);

    window.__revealReady = true;
    expect(runAt("?city=x")).toBe(true);
    vi.advanceTimersByTime(REVEAL_GATE_TIMEOUT_MS + 1);
    expect(flagged()).toBe(true);
  });
});

describe("inline gate: JSON written into the <script>", () => {
  const UNSAFE = ["<", ">", "\u2028", "\u2029"];

  it("cannot close the tag or break a line, and parses back to the same value", () => {
    const hostile = ["</script><img src=x onerror=alert(1)>", "a\u2028b\u2029c"];
    const out = scriptJson(hostile);
    for (const ch of UNSAFE) expect(out).not.toContain(ch);
    expect(JSON.parse(out)).toEqual(hostile);
  });

  it("the shipped script holds no raw tag-closing character from the lists", () => {
    for (const bad of ["</", "\u2028", "\u2029"]) expect(HOME_FILTER_GATE_SCRIPT).not.toContain(bad);
  });
});

describe("inline gate: a remembered «קרוב אליי» is a filter (probe #8102)", () => {
  const near = (setAt, loc = { lat: 32.8, lng: 35 }) => {
    window.localStorage.setItem("mehamakor_home_near_me", String(setAt));
    if (loc) window.localStorage.setItem("user_location", typeof loc === "string" ? loc : JSON.stringify(loc));
  };
  afterEach(() => {
    window.localStorage.removeItem("mehamakor_home_near_me");
    window.localStorage.removeItem("user_location");
  });
  it("the script's copies of the keys equal the client modules' own", async () => {
    const gate = await import("@/lib/home-filter-gate-inline");
    const nearMe = await import("@/lib/home-near-me");
    const location = await import("@/lib/user-location");
    expect(gate.GATE_NEAR_ME_KEY).toBe(nearMe.NEAR_ME_KEY);
    expect(gate.GATE_NEAR_ME_MAX_AGE_MS).toBe(nearMe.NEAR_ME_MAX_AGE_MS);
    expect(gate.GATE_USER_LOCATION_KEY).toBe(location.STORAGE_KEY);
  });
  it("holds the bare home URL and reserves the chip row, as rememberedNearMe() will filter it", async () => {
    near(Date.now());
    const { rememberedNearMe } = await import("@/lib/home-near-me");
    expect(rememberedNearMe()).not.toBeNull();
    expect(runAt("")).toBe(true);
    expect(html.hasAttribute("data-home-city-filtered")).toBe(true);
  });
  it("does not hold for a mark older than a week, a missing or broken location, or no mark", async () => {
    const { rememberedNearMe } = await import("@/lib/home-near-me");
    for (const [setAt, loc] of [[Date.now() - 8 * 864e5, { lat: 32.8, lng: 35 }], [Date.now(), null], [Date.now(), "{\"lat\":\"x\"}"], [0, { lat: 1, lng: 2 }]]) {
      window.localStorage.removeItem("user_location");
      near(setAt, loc);
      expect(runAt("")).toBe(false);
      expect(rememberedNearMe()).toBeNull();
    }
  });
});
