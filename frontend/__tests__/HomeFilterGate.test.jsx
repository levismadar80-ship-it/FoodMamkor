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

import {
  HOME_FILTER_GATE_ATTR,
  HOME_FILTER_GATE_SCRIPT,
  HOME_FILTER_TAGS_ATTR,
  releaseHomeFilterGate,
  scriptJson,
} from "@/lib/home-filter-gate-inline";
import { SERVICE_CHIP_KEYS } from "@/lib/map-chips";
import { useHomeFilterGate, HOME_FILTER_GATE_CAP_MS } from "@/lib/use-home-filter-gate";
import { homeUrlIsDefaultFeed } from "@/lib/use-home-page";
import { CHIPS_CONFIG } from "@/lib/producer-filters";
import { homeParamFor } from "@/lib/filter-taxonomy";
import { REVEAL_GATE_TIMEOUT_MS } from "@/lib/reveal-gate-inline";

const html = document.documentElement;
const flagged = () => html.hasAttribute(HOME_FILTER_GATE_ATTR);
const tagsHeld = () => html.hasAttribute(HOME_FILTER_TAGS_ATTR);
const runAt = (search) => {
  window.history.replaceState(null, "", `/${search}`);
  html.removeAttribute(HOME_FILTER_GATE_ATTR);
  html.removeAttribute(HOME_FILTER_TAGS_ATTR);
  new Function(HOME_FILTER_GATE_SCRIPT)();
  return flagged();
};

afterEach(() => {
  html.removeAttribute(HOME_FILTER_GATE_ATTR);
  html.removeAttribute(HOME_FILTER_TAGS_ATTR);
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
    const { rerender } = renderHook(({ loading }) => useHomeFilterGate(loading), {
      initialProps: { loading: false }, // server data: not loading at hydration
    });
    expect(flagged()).toBe(true);
    rerender({ loading: true });
    expect(flagged()).toBe(true);
    rerender({ loading: false });
    expect(flagged()).toBe(false);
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
  });
});

// MEH-3080 (review of #6405): the applied-filter row is added after hydration
// above the skeleton. The script flags a URL whose filter shows as a tag there,
// and app/globals.css holds the row's line from the first paint (the row's own
// side is in HomeDiscoverySeam.test.jsx).
describe("inline gate: the applied-filter row's line", () => {
  const tagChip = CHIPS_CONFIG.find((c) => !SERVICE_CHIP_KEYS.includes(c.key));
  const promotedChip = CHIPS_CONFIG.find((c) => SERVICE_CHIP_KEYS.includes(c.key));

  it.each([
    ["?category=3", true],
    ["?category=3&category=4", true],
    ["?category=3&city=x", true],
    [`?${homeParamFor(tagChip.key)}=1`, true],
    ["?city=x", false], // the city is the location chip, hidden by the gate
    [`?${homeParamFor(promotedChip.key)}=1`, false], // shown on its own chip
    ["?category=", false],
    ["", false],
  ])("%s → held: %s", (search, held) => {
    runAt(search);
    expect(tagsHeld()).toBe(held);
  });

  it("goes with the gate: the release and the failsafe drop it too", () => {
    runAt("?category=3");
    releaseHomeFilterGate();
    expect(tagsHeld()).toBe(false);

    vi.useFakeTimers();
    runAt("?category=3");
    vi.advanceTimersByTime(REVEAL_GATE_TIMEOUT_MS + 1);
    expect(flagged()).toBe(false);
    expect(tagsHeld()).toBe(false);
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
