/**
 * MEH-2863 — /events kept alive by Next (React <Activity>) and shown again on
 * Back: with a city filter on, the list she left stays on screen while it is
 * refreshed; it used to be swapped for the skeleton. Mocks: EventsUrlSync.test.jsx.
 */
import { Activity } from "react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, waitFor, cleanup, act } from "@testing-library/react";
import EventsClient from "@/app/[locale]/events/EventsClient";
import { FreshSwr } from "./helpers/fresh-swr";
import api from "@/lib/api";
// MEH-3969: the add CTA (components/HostAddCta.jsx) reads the session. A
// business owner, so it stays the link these tab assertions follow (a guest
// gets a dialog button instead — __tests__/HostAddCta.test.jsx).
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: { role: "producer" }, loading: false }) }));

// MEH-1131 (MEH-1085 / DISC-08): /events city + category are deep-linkable and
// mirrored back to the URL via a single shallow history.replaceState writer
// (EventsClient.jsx:157-167). These jsdom tests pin that contract without
// touching the source:
//   1. mount with ?city=&category= seeds state (category validated vs the
//      initial tab's vocabulary)
//   2. changing city / category writes an updated query via replaceState
//   3. switchTab clears city + category from the URL (intentional reset)
// Pattern mirrors __tests__/useHomePageDietChipsUrl.test.jsx (jsdom + a
// history spy) adapted for a full component render.

let params = {}; // drives useSearchParams().get(key)

vi.mock("next/navigation", () => ({
  // MEH-2847: EventsClient reads the category axis with getAll (multi-select);
  // a param may be a string or an array of strings.
  useSearchParams: () => ({
    get: (k) => (k in params ? [].concat(params[k])[0] : null),
    getAll: (k) => (k in params ? [].concat(params[k]) : []),
  }),
}));
// MEH-2245: switching tab is a route change through next-intl's router.
// MEH-3463: the stub router behaves like the real one where it matters here —
// push() writes the URL (keeping an /en prefix) and moves usePathname, which
// is now the ONLY source of the tab.
const nav = vi.hoisted(() => {
  const listeners = new Set();
  return {
    listeners,
    path: () => window.location.pathname.replace(/^\/en(?=\/|$)/, "") || "/",
    emit: () => listeners.forEach((l) => l()),
  };
});
const routerPush = (href) => {
  const prefix = /^\/en(\/|$)/.test(window.location.pathname) ? "/en" : "";
  window.history.pushState(null, "", `${prefix}${href}`);
  nav.emit();
};
const pushMock = vi.fn(routerPush);
vi.mock("@/i18n/navigation", async () => {
  const React = await import("react");
  return {
    useRouter: () => ({ push: pushMock, replace: vi.fn(), prefetch: vi.fn() }),
    usePathname: () =>
      React.useSyncExternalStore(
        (l) => (nav.listeners.add(l), () => nav.listeners.delete(l)),
        nav.path,
      ),
  Link: ({ children, href, ...props }) => (
    <a href={typeof href === "string" ? href : "#"} {...props}>
      {children}
    </a>
  ),
  };
});
vi.mock("next-intl", () => ({
  useTranslations: (ns) => (k) => (ns ? `${ns}.${k}` : k),
  useLocale: () => "he",
}));
vi.mock("next/link", () => ({
  default: ({ children, href }) => <a href={href}>{children}</a>,
}));
// Phosphor icons EventsClient imports by name → inert stubs.
vi.mock("@phosphor-icons/react", () => {
  const Stub = () => null;
  return Object.fromEntries(
    [
      "ArrowCounterClockwise", "ArrowRight", "Basket", "ShoppingBagOpen", "CalendarBlank",
      "CalendarX", "Faders", "CookingPot", "ChalkboardTeacher", "Ticket", "ForkKnife", "MapTrifold", "Path", "Plant",
      "Plus", "Rows", "Storefront", "CaretDown", "MapPin", "Package", "PersonSimpleWalk", "Truck", "X",
    ].map((name) => [name, Stub]),
  );
});
// The row's save heart reads the auth context; not the subject here.
vi.mock("@/components/SaveButton", () => ({ default: () => null }));
// Not under test here; it has its own file (EmptyPageBusinesses.test.jsx).
vi.mock("@/components/EmptyPageBusinesses", () => ({ default: () => null }));
vi.mock("@/lib/cloudinary", () => ({ optimizeCloudinary: (u) => u }));
// MEH-3626: one row per category, so the chip row is drawn once the list is
// in (a loading list no longer draws every chip, then drops the empty ones).
vi.mock("@/lib/api", async () => {
  const { EVENT_CATEGORIES: E, EXPERIENCE_CATEGORIES: X } = await import("@/lib/event-categories");
  const data = [...E, ...X].filter((c) => c.key).map((c, i) => ({
    id: i + 1, title: `event ${i + 1}`, event_date: "2026-12-01", event_time: "10:00",
    city: "חיפה", category: c.key, price: 0, producer_name: "בית עסק", description: "",
  }));
  return { default: { get: vi.fn(() => Promise.resolve({ data })) } };
});
vi.mock("@/lib/cloudinary", () => ({ optimizeCloudinary: (u) => u }));
vi.mock("@/lib/format-date", () => ({ formatEventDate: () => "" }));
vi.mock("@/components/Breadcrumb", () => ({ default: () => null }));
vi.mock("@/components/CalendarView", () => ({ default: () => null }));
// CitySearch stand-in: a controlled input that forwards onChange(value).
vi.mock("@/components/CitySearch", () => ({
  default: ({ value, onChange, label, id }) => (
    <input
      data-testid="city-input"
      aria-label={label}
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));
// ChipScrollRow stand-in: one button per chip, exposing key + active state.
// MEH-2859: the hub row grew to four tabs, two of them gated on their own
// supply fetch. Pinned OFF here so this file keeps testing exactly the
// events/experiences pair it was written for, and so the gates' requests
// do not land in this file's api.get expectations. The four-tab row has
// its own file: __tests__/ListingHubTabs.test.jsx.
vi.mock("@/lib/use-hub-nav-gate", () => ({ useHubNavGate: () => false, useHubNavGateState: () => ({ visible: !!(false), settled: true }) }));
vi.mock("@/components/ChipScrollRow", () => ({
  // MEH-2847: EventsClient passes the selection as an `activeKeys` Set (the
  // real ChipScrollRow's multi-select prop); «הכל» is active while it is empty.
  default: ({ chips, activeKeys, onChipClick }) => (
    <div data-testid="chip-row">
      {chips.map((c) => (
        <button
          key={c.key}
          data-key={c.key}
          data-active={String(c.key === "all" ? activeKeys.size === 0 : activeKeys.has(c.key))}
          onClick={() => onChipClick(c.key)}
        >
          {c.label}
        </button>
      ))}
    </div>
  ),
}));

// MEH-4431: each case swaps api.get's answer for its own (a load that never
// answers, a load that fails). mockReset puts back the list the mock factory
// answers with (vitest 3+: the vi.fn(impl) implementation) and drops the calls.
beforeEach(() => {
  api.get.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

describe("/events shown again (Back)", () => {
  it("keeps the filtered list on screen and refreshes it quietly", async () => {
    // MEH-4467: the list is an SWR read, which skips a request for the same key
    // within 2 s of the last one (dedupingInterval). A real Back comes later
    // than that, so the clock is moved past it before the reshow.
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setTimeout", "clearTimeout", "Date"] });
    window.history.replaceState(null, "", "/events?city=%D7%97%D7%99%D7%A4%D7%94");
    params = { city: "חיפה" };
    const Page = ({ mode }) => (
      <FreshSwr><Activity mode={mode}>
        <EventsClient />
      </Activity></FreshSwr>
    );
    const { rerender } = render(<Page mode="visible" />);
    await waitFor(() => expect(screen.getAllByText("event 1").length).toBeGreaterThan(0));
    // Only the list's own reads: another request that lands late on a busy
    // machine is neither the refresh nor a filtered one.
    const listReads = () => api.get.mock.calls.filter(([, options]) => options?.params?.city);
    const before = listReads().length;

    // the refresh on reshow never answers: whatever shows is what the reshow drew
    api.get.mockImplementation(() => new Promise(() => {}));
    await act(async () => vi.advanceTimersByTime(2500));
    await act(async () => rerender(<Page mode="hidden" />));
    await act(async () => rerender(<Page mode="visible" />));

    await waitFor(() => expect(listReads()).toHaveLength(before + 1));
    vi.useRealTimers();
    expect(listReads().at(-1)[1].params.city).toBe("חיפה");
    expect(screen.getAllByText("event 1").length).toBeGreaterThan(0);
  });

  it("after a failed load, a reshow keeps saying it failed", async () => {
    window.history.replaceState(null, "", "/events?city=%D7%97%D7%99%D7%A4%D7%94");
    params = { city: "חיפה" };
    api.get.mockImplementation(() => Promise.reject(new Error("down")));
    const Page = ({ mode }) => (
      <FreshSwr><Activity mode={mode}>
        <EventsClient />
      </Activity></FreshSwr>
    );
    const { rerender } = render(<Page mode="visible" />);
    expect(await screen.findByTestId("events-load-error")).toBeTruthy();

    await act(async () => rerender(<Page mode="hidden" />));
    await act(async () => rerender(<Page mode="visible" />));
    expect(await screen.findByTestId("events-load-error")).toBeTruthy();
    expect(screen.queryByTestId("events-empty-dataset")).toBeNull();
    expect(screen.queryByTestId("events-no-results")).toBeNull();
  });
});
