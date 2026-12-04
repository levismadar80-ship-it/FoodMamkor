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
import { renderHook } from "@testing-library/react";

vi.mock("@/lib/route-memory", () => ({ consumeHistoryReturn: () => false }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => "/" }));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("next-intl", () => ({ useTranslations: () => (k) => k, useLocale: () => "he" }));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(() => Promise.resolve({ data: [] })) } }));

import { HOME_FILTER_GATE_ATTR, HOME_FILTER_GATE_SCRIPT } from "@/lib/home-filter-gate-inline";
import { useHomeFilterGate, HOME_FILTER_GATE_CAP_MS } from "@/lib/use-home-filter-gate";
import { homeUrlIsDefaultFeed } from "@/lib/use-home-page";
import { CHIPS_CONFIG } from "@/lib/producer-filters";
import { homeParamFor } from "@/lib/filter-taxonomy";
import { REVEAL_GATE_TIMEOUT_MS } from "@/lib/reveal-gate-inline";

const html = document.documentElement;
const flagged = () => html.hasAttribute(HOME_FILTER_GATE_ATTR);
const runAt = (search) => {
  window.history.replaceState(null, "", `/${search}`);
  html.removeAttribute(HOME_FILTER_GATE_ATTR);
  new Function(HOME_FILTER_GATE_SCRIPT)();
  return flagged();
};

afterEach(() => {
  html.removeAttribute(HOME_FILTER_GATE_ATTR);
  delete window.__revealReady;
  vi.useRealTimers();
  window.history.replaceState(null, "", "/");
});

describe("inline gate ↔ readHomeUrl parity", () => {
  const chipParams = CHIPS_CONFIG.map((c) => homeParamFor(c.key));
  const urls = [
    "",
    "?city=%D7%97%D7%99%D7%A4%D7%94",
    "?category=bakery",
    "?city=",
    "?day=%D7%A9%D7%99%D7%A9%D7%99", // a day without a city is not a filter
    "?utm_source=instagram&fbclid=x", // outreach links are default loads
    "?from=map",
    ...chipParams.flatMap((p) => [`?${p}=1`, `?${p}=0`, `?${p}=true`]),
  ];
  it.each(urls)("%s", (search) => {
    const scriptSays = runAt(search);
    expect(scriptSays).toBe(!homeUrlIsDefaultFeed());
  });

  it("control: the list covers both answers", () => {
    const answers = new Set(urls.map(runAt));
    expect(answers).toEqual(new Set([true, false]));
  });
});

describe("useHomeFilterGate", () => {
  it("flagged: holds through the filtered load, drops in the commit that ends it", () => {
    html.setAttribute(HOME_FILTER_GATE_ATTR, "");
    const { result, rerender } = renderHook(({ loading }) => useHomeFilterGate(loading), {
      initialProps: { loading: false }, // server data: not loading at hydration
    });
    expect(result.current).toBe(true);
    expect(flagged()).toBe(true);
    rerender({ loading: true });
    expect(flagged()).toBe(true);
    rerender({ loading: false });
    expect(result.current).toBe(false);
    expect(flagged()).toBe(false);
  });

  it("not flagged: releases at once", () => {
    const { result } = renderHook(() => useHomeFilterGate(false));
    expect(result.current).toBe(false);
  });

  it("a load that never ends still shows the page after the cap", () => {
    vi.useFakeTimers();
    html.setAttribute(HOME_FILTER_GATE_ATTR, "");
    renderHook(() => useHomeFilterGate(true));
    expect(flagged()).toBe(true);
    vi.advanceTimersByTime(HOME_FILTER_GATE_CAP_MS + 1);
    expect(flagged()).toBe(false);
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
