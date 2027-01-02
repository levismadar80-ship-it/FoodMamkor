import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act, render, screen } from "@testing-library/react";
import { useHomePage } from "@/lib/use-home-page";
import { ActiveFilterChip } from "@/app/[locale]/home/ActiveFilterChip";
import api from "@/lib/api";
import { israelToday } from "@/lib/israel-date";
import { addDays } from "@/lib/order-date";

// MEH-1645 — delivery-day filter on the home surface.
// MEH-2036 — the axis became MULTI-SELECT. Every MEH-1645/1771 guarantee below
// is preserved verbatim (city precondition, ghost row, day-only URL dropped,
// non-canonical value dropped, day falls with its city); the assertions moved
// from a string to a SET, and the multi-select cases were added on top.
// Hook: ?day= round-trip (MEH-1083 pattern), day-only URLs dropped (invisible-
// filter guard), day falls with its city, API params carry delivery_day.
// MEH-2186 — ActiveFilterChip is LOCATION-ONLY. MEH-4074 — the day chip and its
// panel are gone: «מתי?» (OrderDateRow) asks for a date, and weekdays only
// arrive from a link shared before it.

const router = { replace: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
// MEH-1774: use-home-page now imports the locale-aware router for the chip
// deep-link. Stub it so next-intl's ESM createNavigation never loads under vitest.
const localeRouterPush = vi.fn();
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children, prefetch, ...p }) => <a href={typeof href === "string" ? href : href?.pathname} {...p}>{children}</a>, 
  useRouter: () => ({ push: localeRouterPush, replace: vi.fn() }),
}));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
// Phosphor glyphs, enumerated by hand,
// not a Proxy — a Proxy's getter runs during import and dereferences the JSX
// runtime before vitest has initialised it (same reason as the equivalent mock
// in ProducersClientDayAxis.test.jsx).
vi.mock("@phosphor-icons/react", () => ({
  ArrowsDownUp: () => null, // MEH-4821: «מיון» (ui/SortSelect.jsx)
  // MEH-2827 PR 4: the «המליצו על בית עסק» links in the empty states.
  ArrowLeft: (p) => <span {...p} />,
  CalendarBlank: (p) => <span {...p} />,
  CaretDown: (p) => <span {...p} />,
  CaretUp: (p) => <span {...p} />,
  MapPin: (p) => <span {...p} />,
  X: (p) => <span {...p} />,
}));
vi.mock("next-intl", () => ({
  useLocale: () => "he",
  useTranslations: () => (k, v) => (v ? `${k}:${JSON.stringify(v)}` : k),
}));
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
vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(() => Promise.resolve({ data: [] })) },
}));

beforeEach(() => {
  api.get.mockClear();
  localeRouterPush.mockClear();
  window.sessionStorage.clear();
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
});

/** Params of the last GET /producers. */
const lastParams = () => api.get.mock.calls.findLast(([path]) => path === "/producers")[1].params;
const urlParam = (key) => new URLSearchParams(window.location.search).get(key);
const link = (qs) => window.history.replaceState(null, "", `/?${new URLSearchParams(qs)}`);

// MEH-4074: one «מתי?» replaced picking a weekday on home. A date needs no
// city; the weekdays are read only from links shared before it.
describe("useHomePage «מתי?» (MEH-4074)", () => {
  // The real Israel day: use-israel-today reads the clock.
  // eslint-disable-next-line no-restricted-syntax -- the test's own date, on the clock the hook reads; nothing is hydrated here
  const date = addDays(israelToday(), 3);

  it("a picked date is sent and written to the URL, with no city needed", () => {
    const { result } = renderHook(() => useHomePage());
    act(() => result.current.handleWhen(date));
    expect(lastParams()).toMatchObject({ available_on: date });
    expect(urlParam("available_on")).toBe(date);
    expect(result.current.locationModalOpen).toBe(false);
  });

  it("clearing it drops it from the request and the URL and keeps the city", () => {
    const { result } = renderHook(() => useHomePage());
    act(() => result.current.handleCitySelected("חיפה"));
    act(() => result.current.handleWhen(date));
    expect(lastParams()).toMatchObject({ delivery_city: "חיפה", available_on: date });
    act(() => result.current.handleWhen(""));
    expect(lastParams()).toMatchObject({ delivery_city: "חיפה" });
    expect(lastParams()).not.toHaveProperty("available_on");
    expect(urlParam("available_on")).toBeNull();
    expect(urlParam("city")).toBe("חיפה");
  });

  it("the date survives a city switch, a category and a clear of the location", () => {
    const { result } = renderHook(() => useHomePage());
    act(() => result.current.handleWhen(date));
    act(() => result.current.handleCitySelected("עכו"));
    act(() => result.current.handleCategorySelect(["3"]));
    expect(lastParams()).toMatchObject({ delivery_city: "עכו", category: ["3"], available_on: date });
    act(() => result.current.handleClearLocation());
    expect(lastParams()).toMatchObject({ available_on: date });
  });

  it.each(["available_on", "order_date"])("a link with ?%s= opens filtered by that date", (key) => {
    link({ [key]: date });
    const { result } = renderHook(() => useHomePage());
    expect(result.current.filters.available_on).toBe(date);
    expect(lastParams()).toMatchObject({ available_on: date });
  });

  it.each(["2020-01-01", "2026-02-30", "tomorrow"])("a link with the date %s shows no date and sends none", (bad) => {
    link({ available_on: bad });
    const { result } = renderHook(() => useHomePage());
    expect(result.current.filters.available_on).toBe("");
    expect(api.get.mock.calls.some(([, o]) => o?.params?.available_on)).toBe(false);
  });

  it("navigateToChip carries the date to /producers", () => {
    const { result } = renderHook(() => useHomePage());
    act(() => result.current.handleWhen(date));
    act(() => result.current.navigateToChip("has_delivery"));
    const qs = new URLSearchParams(localeRouterPush.mock.calls.at(-1)[0].split("?")[1]);
    expect(qs.get("available_on")).toBe(date);
  });
});

describe("useHomePage weekdays from a link shared before «מתי?» (MEH-1645)", () => {
  it("hydrates ?city=&day= from the URL but DROPS a day-only URL (invisible-filter guard)", () => {
    window.history.replaceState(null, "", `/?city=${encodeURIComponent("חיפה")}&day=${encodeURIComponent("רביעי")}`);
    const { result } = renderHook(() => useHomePage());
    expect(result.current.daysActive).toEqual(["רביעי"]);

    window.history.replaceState(null, "", `/?day=${encodeURIComponent("רביעי")}`);
    const { result: dayOnly } = renderHook(() => useHomePage());
    expect(dayOnly.current.daysActive).toEqual([]);
  });

  it("drops a NON-CANONICAL ?day= on hydration (would 422 → silently stale grid)", () => {
    window.history.replaceState(
      null,
      "",
      `/?city=${encodeURIComponent("חיפה")}&day=not-a-real-day`,
    );
    const { result } = renderHook(() => useHomePage());
    expect(result.current.daysActive).toEqual([]);
    // And the initial fetch must NOT carry the invalid value.
    const badCall = api.get.mock.calls.find(
      ([path, opts]) => path === "/producers" && opts?.params?.delivery_days,
    );
    expect(badCall).toBeUndefined();
  });

  it("hydrates a repeated ?day=, dropping invalid + duplicate members", () => {
    const e = encodeURIComponent;
    window.history.replaceState(
      null,
      "",
      `/?city=${e("חיפה")}&day=${e("רביעי")}&day=${e("רביעי")}&day=nope&day=${e("שישי")}`,
    );
    const { result } = renderHook(() => useHomePage());
    expect(result.current.daysActive).toEqual(["רביעי", "שישי"]);
  });

  const twoDays = () => {
    window.history.replaceState(null, "", `/?${new URLSearchParams([["city", "חיפה"], ["day", "רביעי"], ["day", "שישי"]])}`);
    return renderHook(() => useHomePage());
  };

  it("clearing the location clears the days with it", () => {
    const { result } = twoDays();
    expect(lastParams()).toMatchObject({ delivery_city: "חיפה", delivery_days: ["רביעי", "שישי"] });
    act(() => result.current.handleClearLocation());
    expect(result.current.daysActive).toEqual([]);
    expect(result.current.cityActive).toBeNull();
    expect(window.location.search).not.toContain("day=");
  });

  it("the days survive a city switch", () => {
    const { result } = twoDays();
    act(() => result.current.handleCitySelected("עכו"));
    expect(lastParams()).toMatchObject({ delivery_city: "עכו", delivery_days: ["רביעי", "שישי"] });
  });

  it("handleClearDays drops the whole set but KEEPS the city", () => {
    const { result } = twoDays();
    act(() => result.current.handleClearDays());
    expect(result.current.daysActive).toEqual([]);
    expect(result.current.cityActive).toBe("חיפה");
    expect(window.location.search).not.toContain("day=");
  });

  it("picking a date replaces the days: one question, one answer", () => {
    const { result } = twoDays();
    // eslint-disable-next-line no-restricted-syntax -- the test's own date, on the clock the hook reads; nothing is hydrated here
    const date = addDays(israelToday(), 1);
    act(() => result.current.handleWhen(date));
    expect(result.current.daysActive).toEqual([]);
    expect(lastParams()).toMatchObject({ delivery_city: "חיפה", available_on: date });
    expect(lastParams()).not.toHaveProperty("delivery_days");
  });

  // The MEH-1826 silent-drop trap: home serializes `?day=`, /producers reads
  // `?delivery_days=`. This asserts the HOP emits the NAME THE FAR SIDE READS.
  it("navigateToChip hops with delivery_days (NOT home's own ?day=)", () => {
    const { result } = twoDays();
    act(() => result.current.navigateToChip("has_delivery"));
    const qs = new URLSearchParams(localeRouterPush.mock.calls.at(-1)[0].split("?")[1]);
    expect(qs.getAll("delivery_days")).toEqual(["רביעי", "שישי"]);
    expect(qs.getAll("day")).toEqual([]);
    expect(qs.get("city")).toBe("חיפה");
  });
});

describe("ActiveFilterChip is LOCATION-ONLY (MEH-2186)", () => {
  it("renders the plain city form even when days are active elsewhere", () => {
    render(<ActiveFilterChip geoActive={false} cityActive="חיפה" onClear={vi.fn()} />);
    expect(screen.getByText('home.producers.city_chip:{"city":"חיפה"}')).toBeInTheDocument();
    // The day value belongs to the day chip now — exactly once on screen.
    expect(screen.queryByText(/city_day_chip/)).not.toBeInTheDocument();
    expect(screen.queryByText(/days_chip_more/)).not.toBeInTheDocument();
  });

  it("ignores a daysActive prop entirely if a stale call site still passes one", () => {
    // A leftover prop must not resurrect the deleted label — the component no
    // longer destructures it, so this is the regression guard for a partial
    // revert of the call-site change.
    render(
      <ActiveFilterChip
        geoActive={false}
        cityActive="חיפה"
        daysActive={["שישי", "שלישי"]}
        onClear={vi.fn()}
      />,
    );
    expect(screen.getByText('home.producers.city_chip:{"city":"חיפה"}')).toBeInTheDocument();
    expect(screen.getByTestId("location-filter-chip")).toHaveAttribute(
      "aria-label",
      'remove:{"label":"home.producers.city_chip:{\\"city\\":\\"חיפה\\"}"}',
    );
  });
});
