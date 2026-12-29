import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { HomeProducersGrid } from "@/app/[locale]/home/HomeProducersGrid";
import HomeFilterPanel from "@/app/[locale]/home/HomeFilterPanel";
import { showReal } from "./helpers/real-dynamic";
import { OPEN_NOW_CHIP_MIN } from "@/lib/producer-filters";

/**
 * MEH-2131 — the open-now gate as HOME wires it.
 *
 * This file exists for one wiring decision that a unit test on
 * `openNowChipVisible` cannot see: what home passes as `catalogFullyLoaded`.
 *
 * Home's `hasMore` is `visibleCount < producers.length` (use-home-page.js:819)
 * — a DISPLAY collapse behind "עוד בתי עסק", not "more pages unfetched". The
 * first version of this wiring passed `!hasMore`, so with more than one
 * screenful of results the zero-result half never ran and the chip rendered at
 * 3am exactly as before. The guard was correct; the argument was wrong, and
 * every unit test still passed.
 *
 * The self-QA harness caught it. This suite is that catch made permanent, and
 * the `hasMore` case below is the one that fails if the argument regresses.
 */

// MEH-2767: the chip gate counts the unfiltered snapshot hook; see the helper.
import { setCatalogSnapshot } from "./helpers/catalog-snapshot";
// The panel's code loads when it is opened; here it is there at once.
vi.mock("next/dynamic", async () => ({ default: (await import("./helpers/real-dynamic")).realDynamic() }));
vi.mock("@/components/ui/window-chunk", () => ({ windowChunk: (load) => load, WindowLoading: () => null }));
showReal({ HomeFilterPanel });
vi.mock("@/lib/use-catalog-snapshot", async () =>
  (await import("./helpers/catalog-snapshot")).catalogSnapshotMock);
vi.mock("@/lib/use-chip-copy", async () => (await import("./helpers/he-chip-copy")).chipCopyMock);
vi.mock("next-intl", () => ({
  useTranslations: () => (k, v) => (v ? `${k}:${JSON.stringify(v)}` : k),
}));
vi.mock("next/link", () => ({
  default: ({ children, href, ...p }) => <a href={href} {...p}>{children}</a>,
}));
vi.mock("framer-motion", () => ({
  useInView: () => true,
  motion: {
    div: ({ children, initial, whileInView, viewport, transition, ...p }) => (
      <div {...p}>{children}</div>
    ),
  },
}));
vi.mock("@/components/ProducerCard", () => ({ default: () => <div /> }));
vi.mock("@/components/Skeleton", () => ({ SkeletonProducerGrid: () => <div /> }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children, prefetch, ...p }) => <a href={typeof href === "string" ? href : href?.pathname} {...p}>{children}</a>, 
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
// MEH-2173: the axes moved off the flat row and into the FilterSheet, so the
// stand-in moves with them. Same contract as the ChipScrollRow mock it replaces
// — render each chip handed in, so "is the axis OFFERED" stays a question about
// HomeProducersGrid's list and not about the panel's internals.
//
// The panel is drawn only while it is open, so every case opens it by prop and
// not by a click: a broken trigger would red seven gate cases and name none of
// them. That a click opens it is asserted in HomePromotedFilters.test.jsx and e2e.
// MEH-2748: the real sheet attaches chip words via useChipCopy(); the stand-in
// runs the same resolver over he.json so the label it prints is the shipped one.
vi.mock("@/components/FilterSheet", async () => {
  const { heChipCopy } = await import("./helpers/he-chip-copy");
  return {
    default: ({ chips = [] }) => (
      <div data-testid="chip-row">
        {chips.map(heChipCopy).map((c) => (
          <span key={c.key} data-testid={`chip-${c.key}`}>{c.label}</span>
        ))}
      </div>
    ),
  };
});

const CHIP = () => screen.queryByTestId("chip-open_for_orders_now");

// MEH-2243: the clock is PINNED, and the window is built from the pinned clock
// INSIDE each case — never at import. The previous form keyed `openAllDay()`
// by the run's own day at import time, which is right at any hour except one:
// a suite that starts at 23:5x Asia/Jerusalem and asserts after midnight has
// a window for yesterday and a component reading today (CI run 33682258984,
// 20:57Z → 21:03Z, 2 failed). A fixed window would be the opposite defect —
// pass or fail by the day, the MEH-1881 spec's bug — so the day is still
// derived, only from a clock that cannot move under the test.
//
// `toFake: ["Date"]` only: the clock this suite controls is the component's
// own `setOpenNowClock(new Date())` effect (HomeProducersGrid.jsx:161 —
// ProducerCard, the consumer of hours.js, is stubbed above), and nothing
// here needs timers, so the RTL render path keeps real
// setTimeout/queueMicrotask.
// PINNED is a Wednesday at 12:00 Asia/Jerusalem (IDT, UTC+3) — mid-day, as
// far from both midnights as a moment can be.
const PINNED = new Date("2026-09-02T09:00:00Z");
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(PINNED);
});
afterEach(() => {
  vi.useRealTimers();
});

const DAY_KEYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
function todayKey(now = new Date()) {
  const wd = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Jerusalem",
    weekday: "short",
  }).format(now);
  return DAY_KEYS[["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(wd)];
}
// A function, not a constant: evaluated per case, after the clock is pinned,
// from the SAME `new Date()` the component reads. Keying it at import is the
// flake this ticket closes.
const openAllDay = () => ({ [todayKey()]: [{ open: "00:00", close: "23:59" }] });
// Truthy, so it passes the coverage count — and open on no day, so only the
// zero-result condition can act on it.
const NEVER_OPEN = {};

// MEH-4237: kosher is gated at 1 now, and it is this file's control chip, so
// every row carries a certificate.
const rows = (n, order_window) =>
  Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    order_window,
    has_current_kashrut: true,
  }));

// MEH-2767: the gate counts the snapshot — make it the rendered fixture.
const props = (producers, overrides = {}) =>
  (setCatalogSnapshot(producers), propsBase(producers, overrides));
const propsBase = (producers, overrides = {}) => ({
  producers,
  producersLoading: false,
  visibleProducers: producers,
  hasMore: false,
  visibleCount: producers.length,
  filters: { category: [], delivery_city: "", delivery_days: [] },
  chips: {},
  categories: [],
  showNewUserHint: false,
  fridayMode: false,
  onRemoveChip: () => {},
  // MEH-2173 wiring.
  onToggleChip: () => {},
  onClearChips: () => {},
  filterSheetOpen: true,
  onToggleFilterSheet: () => {},
  onCloseFilterSheet: () => {},
  onClearCategory: () => {},
  onLoadMore: () => {},
  ...overrides,
});

const MANY = OPEN_NOW_CHIP_MIN + 5;

describe("MEH-2131 — the open-now chip home offers (MEH-2173: in the sheet)", () => {
  it("CONTROL (MEH-2243): the window is keyed by the PINNED clock, not the import clock", () => {
    // 2026-09-02T09:00Z is a Wednesday in Asia/Jerusalem. If this ever reads
    // the machine's real day, every "open now" case below is day-dependent
    // again and the midnight flake is back.
    expect(Object.keys(openAllDay())).toEqual(["wednesday"]);
  });

  it("CONTROL: the axis list renders and other chips are unaffected", () => {
    render(<HomeProducersGrid {...props(rows(MANY, openAllDay()))} />);
    // Without this, every "chip absent" assertion below would also be satisfied
    // by a row that failed to render at all.
    expect(screen.getByTestId("chip-kosher")).toBeTruthy();
  });

  it("offers the chip when businesses are open now", () => {
    render(<HomeProducersGrid {...props(rows(MANY, openAllDay()))} />);
    expect(CHIP()).toBeTruthy();
    expect(CHIP().textContent).toBe("פתוחים להזמנות עכשיו");
  });

  it("withholds it when coverage passes but nothing is open", () => {
    render(<HomeProducersGrid {...props(rows(MANY, NEVER_OPEN))} />);
    expect(CHIP()).toBeNull();
    expect(screen.getByTestId("chip-kosher")).toBeTruthy();
  });

  it("keeps it for a URL-active filter even with nothing open", () => {
    render(
      <HomeProducersGrid
        {...props(rows(MANY, NEVER_OPEN), { chips: { open_for_orders_now: true } })}
      />,
    );
    expect(CHIP()).toBeTruthy();
  });

  it("withholds it below the coverage threshold, even when open", () => {
    render(<HomeProducersGrid {...props(rows(OPEN_NOW_CHIP_MIN - 1, openAllDay()))} />);
    expect(CHIP()).toBeNull();
  });

  // ── The regression this file exists for ──────────────────────────────
  it("still withholds it when hasMore is true — hasMore is a DISPLAY collapse", () => {
    // `hasMore` true with a fully-fetched list is home's normal state: more
    // results exist than are currently rendered. If this component ever goes
    // back to passing `!hasMore` as `catalogFullyLoaded`, the zero-result half
    // stops running here and this case goes red — which is exactly what the
    // self-QA harness observed before the argument was corrected.
    render(
      <HomeProducersGrid
        {...props(rows(MANY, NEVER_OPEN), { hasMore: true, visibleCount: 8 })}
      />,
    );
    expect(CHIP()).toBeNull();
  });

  it("...and still offers it when hasMore is true and something IS open", () => {
    // The mirror, so the case above cannot pass by hiding the chip always.
    render(
      <HomeProducersGrid
        {...props(rows(MANY, openAllDay()), { hasMore: true, visibleCount: 8 })}
      />,
    );
    expect(CHIP()).toBeTruthy();
  });
});
