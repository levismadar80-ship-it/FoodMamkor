import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { withTopBar } from "./helpers/top-bar";
import ProducersClient from "@/components/ProducersClient";
import {
  buildChipParams,
  OPEN_NOW_CHIP_MIN,
  PRODUCERS_CHIPS_DEFAULT as CHIPS_DEFAULT,
} from "@/lib/producer-filters";

/**
 * MEH-1881 — the "פתוח להזמנות עכשיו" chip and its data gate.
 *
 * The gate is the point of the ticket, so `@/lib/producer-filters` is
 * deliberately NOT mocked here (unlike the sibling ProducersClient specs, which
 * stub it to `CHIPS_CONFIG: []`). The real CHIPS_CONFIG and the real
 * OPEN_NOW_CHIP_MIN drive these assertions — a stubbed config would let the
 * gate pass while the shipped threshold was anything at all.
 *
 * The load-bearing assertions are the ABSENT one and the deep-link one. "Chip
 * renders when coverage is high" passes identically against a component with no
 * gate at all, so it cannot tell the feature from the bug it exists to prevent.
 */

const router = { replace: vi.fn(), push: vi.fn() };
let params = {};

// MEH-819: ProducersClient now mounts EnSearchNotice, which pulls LanguageToggle
// -> @/i18n/navigation -> next-intl's createNavigation, which imports
// next/navigation for real and fails under the partial mocks in this file.
// Stubbed here; the notice's own contract lives in EnSearchNotice.test.jsx and
// its mount on /producers is pinned in ProducersClientSearch.test.jsx.
// MEH-2767: the chip gate counts the unfiltered snapshot hook; see the helper.
import { setCatalogSnapshot } from "./helpers/catalog-snapshot";

const show = withTopBar("/producers");
vi.mock("@/lib/use-catalog-snapshot", async () =>
  (await import("./helpers/catalog-snapshot")).catalogSnapshotMock);
vi.mock("@/lib/use-chip-copy", async () => (await import("./helpers/he-chip-copy")).chipCopyMock);
vi.mock("@/components/EnSearchNotice", () => ({ default: () => null }));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useSearchParams: () => ({
    get: (k) => (k in params ? params[k] : null),
    getAll: (k) => (k in params ? [params[k]] : []),
  }),
}));
vi.mock("next-intl", () => ({ useLocale: () => "he", useTranslations: (s) => (k) => (s ? `${s}.${k}` : k) }));
vi.mock("next/link", () => ({ default: ({ children, href }) => <a href={href}>{children}</a> }));
vi.mock("@phosphor-icons/react", () => ({
  ArrowsDownUp: () => null, // MEH-4821: «מיון» (ui/SortSelect.jsx)
  Info: () => null, // the ⓘ beside an option that has an explanation (FilterOption.jsx)
  Check: () => null, // the tick of an option that is on (FilterOption.jsx)
  ShoppingBagOpen: () => null, // MEH-3080: the surprise-bag sign (SearchOffers.jsx)
  // MEH-3824: offer-switch icons (lib/chip-icons.js)
  Basket: () => null,
  ShoppingBag: () => null, // MEH-4000: site_orders chip icon
  CalendarCheck: () => null, // MEH-4475: open_saturday chip icon
  UsersThree: () => null,
  PersonSimpleWalk: () => null, // 15/12: pickup (lib/fulfillment-icons.js)
  Ticket: () => null, // 15/12: experiences
  ChefHat: () => null,
  Crosshair: () => null,
  CookingPot: () => null,
  // MEH-2827 PR 4: the «המליצו על בית עסק» links in the empty states.
  ArrowLeft: (p) => <span {...p} />,
  // MEH-2131: the open-now chip's leading glyph (lib/chip-icons.js). Absent
  // here, the whole suite dies at import with "No \"Clock\" export is defined".
  Clock: (p) => <span {...p} />,
  // Glyphs of the filter row (MEH-2186).
  // This mock is enumerated by hand (a Proxy dereferences the JSX runtime at
  // import time), so a glyph the component imports and this list omits kills
  // the whole file at import with 'No "X" export is defined' — the same trap
  // the MEH-2131 note above records.
  CalendarBlank: (p) => <span {...p} />,
  CaretUp: (p) => <span {...p} />,
  X: (p) => <span {...p} />,
  Faders: (p) => <span {...p} />,  // MEH-1862 — the "סינון" trigger icon
  MagnifyingGlass: (p) => <span {...p} />,
  MapPin: (p) => <span {...p} />,
  MapTrifold: (p) => <span {...p} />,
  SquaresFour: (p) => <span {...p} />,
  Rows: (p) => <span {...p} />,
  Plant: (p) => <span {...p} />,
  Leaf: (p) => <span {...p} />,
  // MEH-2169: chip-icons.js gained vegetarian -> Carrot and
  // no_added_sugar -> Cube. This mock enumerates exports by hand, so a new
  // glyph in the registry kills the whole suite at import time with
  // 'No "Carrot" export is defined' — not a failing assertion, a dead file.
  Carrot: (p) => <span {...p} />,
  Cube: (p) => <span {...p} />,
  CaretDown: (p) => <span {...p} />,
  SealCheck: (p) => <span {...p} />,
  Truck: (p) => <span {...p} />,
  // MEH-2046: chip-icons maps pickup_points -> Package.
  Package: (p) => <span {...p} />,
  Storefront: () => null, // MEH-2598: chip-icons on_site
  Certificate: (p) => <span {...p} />,
  GrainsSlash: (p) => <span {...p} />,
  Barn: (p) => <span {...p} />,
  Medal: (p) => <span {...p} />,
  HandHeart: (p) => <span {...p} />,
  DropSlash: (p) => <span {...p} />,
  FlowerTulip: (p) => <span {...p} />,
}));

// Stub the icon module so the real Phosphor glyphs it maps (category-registry
// pulls CATEGORY_ICONS from here) don't need to be enumerated in the partial
// phosphor mock above. The open-now chip has no icon entry in chip-icons.js, so
// it passes through withChipIcons text-only and needs no glyph of its own.
vi.mock("@/components/icons/CategoryIcons", () => {
  const Glyph = (p) => <span {...p} />;
  return {
    CATEGORY_GLYPHS: {},
    Meat: Glyph,
    FishSimple: Glyph,
    Cheese: Glyph,
    Bread: Glyph,
    OliveOil: Glyph,
    Hive: Glyph,
  };
});
vi.mock("@/components/Breadcrumb", () => ({ default: () => null }));
vi.mock("@/components/ProducerCard", () => ({ default: () => <div data-testid="card" /> }));
vi.mock("@/components/LocationModal", () => ({ default: () => null }));
vi.mock("@/components/Skeleton", () => ({ SkeletonProducerGrid: () => null }));
// Renders every chip it is handed as a button labelled by key, so "is the chip
// in the DOM" is a question about ProducersClient's chip list and not about
// ChipScrollRow's internals.
vi.mock("@/components/ChipScrollRow", () => ({
  default: ({ chips = [], onChipClick }) => (
    <div data-testid="chip-row">
      {chips.map((c) => (
        <button key={c.key} data-testid={`chip-${c.key}`} onClick={() => onChipClick(c.key)}>
          {c.label}
        </button>
      ))}
    </div>
  ),
}));
vi.mock("@/lib/use-user-city", () => ({
  readUserCity: () => null,
  useUserCity: () => ({ setCity: vi.fn(), clearCity: vi.fn() }),
  useUserCityInRender: () => null,
}));
vi.mock("@/lib/recently-viewed", () => ({ getRecentlyViewedIds: () => [] }));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/lib/api", () => ({
  default: {
    get: vi.fn(() => Promise.resolve({ data: [], headers: { "x-total-count": "0" } })),
  },
}));

// MEH-2131: an ALWAYS-OPEN window (every day, all day) rather than the original
// `{ sunday: 09:00-13:00 }`.
//
// This suite's subject is the COVERAGE gate (MEH-1881: are there enough
// declared windows to offer the filter?). MEH-2131 added a second, independent
// condition — is anything open right now — and with a Sunday-only fixture the
// coverage cases started passing or failing according to the day the suite ran
// on. That is a spec whose result depends on the wall clock, which is not a
// property anyone chose. An always-open window holds the new condition constant
// so these cases measure only the thing they are named for.
//
// The zero-result condition gets its own deterministic fixture below, and its
// injected-clock coverage lives in OpenNowChipGate.test.js.
const WINDOW = {
  sunday: [{ open: "00:00", close: "23:59" }],
  monday: [{ open: "00:00", close: "23:59" }],
  tuesday: [{ open: "00:00", close: "23:59" }],
  wednesday: [{ open: "00:00", close: "23:59" }],
  thursday: [{ open: "00:00", close: "23:59" }],
  friday: [{ open: "00:00", close: "23:59" }],
  saturday: [{ open: "00:00", close: "23:59" }],
};

// Declared, but open on no day at all. `{}` is truthy, so it PASSES the
// coverage count — which is exactly what makes it the discriminating fixture
// for the zero-result half: the only thing that can hide the chip here is the
// MEH-2131 condition, never the MEH-1881 one.
const NEVER_OPEN_WINDOW = {};

/** `n` producers carrying a declared window, plus `extra` carrying none. */
function items(n, extra = 0, window = WINDOW) {
  const rows = [];
  for (let i = 0; i < n; i += 1) {
    // MEH-4237: kosher (this file's control chip) is gated at 1 now.
    rows.push({
      id: `w${i}`,
      name: `עם חלון ${i}`,
      categories: [],
      order_window: window,
      has_current_kashrut: true,
    });
  }
  for (let i = 0; i < extra; i += 1) {
    rows.push({ id: `n${i}`, name: `בלי חלון ${i}`, categories: [], order_window: null });
  }
  return rows;
}

// MEH-2767: the gate counts the snapshot — make it the rendered fixture.
const props = (initialItems) => (setCatalogSnapshot(initialItems), propsBase(initialItems));
const propsBase = (initialItems) => ({
  initialItems,
  initialTotal: initialItems.length,
  initialPage: 1,
  totalPages: 1,
  perPage: 12,
});

// MEH-1862: the attribute chips moved off the row and into the FilterSheet, so
// every assertion below has to OPEN the sheet before it can see anything.
//
// This is not a mechanical query update, and skipping it would have been the
// dangerous outcome rather than a red suite. With the sheet closed, EVERY
// attribute chip is absent from the DOM — so `expect(CHIP()).toBeNull()` (the
// case this file calls "the discriminating case") would have kept passing while
// testing nothing at all: green because the gate works, and green because the
// sheet is shut, with nothing in the output telling the two apart. That is the
// "a green with two possible causes is not a signal" trap in
// .claude/rules/testing.md, and relocating chips into a closed panel converts
// every absence assertion about them into one by construction.
//
// openSheet() is therefore part of the assertion, not setup noise: it restores
// the precondition that the chip COULD be visible, which is what makes its
// absence mean the gate.
// Idempotent on purpose: the trigger TOGGLES, and several cases below call
// CHIP() twice in one test (truthy, then textContent). A blind click would shut
// the sheet on the second call and the assertion would fail for a reason that
// has nothing to do with the gate.
// Awaited: the panel holds its choices until their numbers come
// (lib/use-facet-counts.js useHoldChoices).
const openSheet = async () => {
  const btn = screen.getByTestId("header-filters-button");
  if (btn.getAttribute("aria-expanded") !== "true") fireEvent.click(btn);
  await screen.findByTestId("filter-sheet-body"); // downloaded on the press
  await waitFor(() => expect(screen.queryByTestId("filter-sheet-choices-pending")).toBeNull());
};
const CHIP = async () => {
  await openSheet();
  return screen.queryByTestId("chip-open_for_orders_now");
};

// MEH-3098: WINDOW is open 00:00–23:59, so in the last minute of an Israel day
// nothing is open and the MEH-2131 condition hides the chip — this file failed
// at 22:02 UTC (≈00:00 Israel). Freeze the clock at Israel noon so every case
// measures only what it is named for. Only Date is faked: real timers keep
// Testing Library's async waits working.
const ISRAEL_NOON = new Date("2026-11-17T10:00:00Z");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(ISRAEL_NOON);
  window.history.replaceState(null, "", "/");
  params = {};
  router.replace.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("MEH-1881 — open-now chip data gate", () => {
  it("the threshold is a real exported number, not a literal echoed by the test", () => {
    // Guards against the whole file passing vacuously if the constant is ever
    // removed or turned into undefined — `x >= undefined` is false forever.
    expect(typeof OPEN_NOW_CHIP_MIN).toBe("number");
    expect(OPEN_NOW_CHIP_MIN).toBeGreaterThan(0);
  });

  it("renders the chip once coverage reaches the threshold", async () => {
    show(<ProducersClient {...props(items(OPEN_NOW_CHIP_MIN))} />);
    expect(await CHIP()).toBeTruthy();
    // MEH-2131: the Sapir-LOCKED plural copy (was MEH-1881's singular).
    expect((await CHIP()).textContent).toContain("פתוחים להזמנות עכשיו");
  });

  it("keeps the chip OUT of the DOM one below the threshold — the discriminating case", async () => {
    show(<ProducersClient {...props(items(OPEN_NOW_CHIP_MIN - 1, 20))} />);
    expect(await CHIP()).toBeNull();
    // The rest of the row is untouched: this is a gate on one chip, not a
    // collapse of the filter row.
    expect(screen.getByTestId("chip-kosher")).toBeTruthy();
  });

  it("counts only producers that actually declared a window", async () => {
    // Plenty of businesses loaded, almost none with a window — the count must
    // follow the field, not the list length.
    show(<ProducersClient {...props(items(1, 50))} />);
    expect(await CHIP()).toBeNull();
  });

  it("shows the chip below the threshold when the filter is active via the URL", async () => {
    // Otherwise a deep-linked ?open_for_orders_now=1 strands the visitor with a
    // filter whose effect she can see and whose control she cannot reach.
    params = { open_for_orders_now: "1" };
    show(<ProducersClient {...props(items(1))} />);
    expect(await CHIP()).toBeTruthy();
  });

  // ── MEH-2131: the zero-result half of the gate, at component level ──
  //
  // The unit-level proof with injected clocks is OpenNowChipGate.test.js; this
  // pair exists because the guard has to be WIRED for any of that to matter,
  // and a helper nobody calls is the classic way a green suite covers nothing.
  it("MEH-2131: hides the chip when coverage passes but nothing is open", async () => {
    // Well past the coverage threshold, every one of them declaring a window —
    // so MEH-1881's gate would show the chip here, and only the zero-result
    // condition can hide it.
    show(
      <ProducersClient
        {...props(items(OPEN_NOW_CHIP_MIN + 5, 0, NEVER_OPEN_WINDOW))}
      />,
    );
    expect(await CHIP()).toBeNull();
    // Still a gate on ONE chip, not a collapse of the row.
    expect(screen.getByTestId("chip-kosher")).toBeTruthy();
  });

  it("MEH-2131: a URL-active filter keeps its chip even with nothing open", async () => {
    // Without this carve-out a deep-linked ?open_for_orders_now=1 strands the
    // visitor with a filter she can see the effect of and cannot switch off.
    // This suite mocks useSearchParams over the `params` object (reset in
    // beforeEach), so a deep link is expressed by seeding it — the same way
    // ProducersClient.initChipsFromParams reads it: `get(key) === "1"`.
    params.open_for_orders_now = "1";
    show(
      <ProducersClient
        {...props(items(OPEN_NOW_CHIP_MIN + 5, 0, NEVER_OPEN_WINDOW))}
      />,
    );
    expect(await CHIP()).toBeTruthy();
  });

  it("writes the param to the URL when toggled on", async () => {
    show(<ProducersClient {...props(items(OPEN_NOW_CHIP_MIN))} />);
    fireEvent.click(await CHIP());
    expect(
      new URLSearchParams(window.location.search).get("open_for_orders_now"),
    ).toBe("1");
  });
});

describe("MEH-1881 — the chip's params and defaults", () => {
  it("is off by default, so the listing is untouched until asked", () => {
    expect(CHIPS_DEFAULT.open_for_orders_now).toBe(false);
    expect(buildChipParams(CHIPS_DEFAULT)).not.toHaveProperty("open_for_orders_now");
  });

  it("maps to the API param the backend reads", () => {
    expect(
      buildChipParams({ ...CHIPS_DEFAULT, open_for_orders_now: true }),
    ).toMatchObject({ open_for_orders_now: true });
  });
});
