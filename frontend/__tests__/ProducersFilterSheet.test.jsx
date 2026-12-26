import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import ProducersClient from "@/components/ProducersClient";
import { PRODUCERS_CHIPS_CONFIG, withChipGroups } from "@/lib/producer-filters";
import { israelToday } from "@/lib/israel-date";
import { TOGGLE_CHIPS } from "@/lib/map-chips";

/**
 * MEH-1862 — the /producers attribute axes live in the FilterSheet, at every
 * inventory level.
 *
 * WHAT THIS TICKET ACTUALLY SHIPPED, AND WHY IT DIFFERS FROM ITS OWN SPEC.
 * The card specced an inventory THRESHOLD: below 15 approved businesses the
 * attribute row would not render at all; at 15+ it would collapse into a sheet.
 * The threshold half was dropped, with the rationale recorded on the card. Two
 * reasons, both measurable rather than aesthetic:
 *
 *   1. `producer-filters.js` carries a written decision from MEH-1934 —
 *      "existing ones are never retro-gated" — because hiding an axis that has
 *      data REMOVES a working filter. Hiding the row below 15 is exactly that,
 *      for seven axes at once.
 *   2. Every value is below 15 today, so the `>= 15` branch (the sheet — i.e.
 *      most of the work) would never have rendered, and the only observable
 *      effect of shipping the card verbatim would have been the deletion.
 *
 * Relocating reaches the card's stated §1 goal — fewer chips competing for
 * attention on the surface — without removing a capability, and it converges
 * /producers onto the IA /map has run since MEH-1368.
 *
 * `@/lib/producer-filters` and `@/components/FilterSheet` are deliberately NOT
 * mocked: the real chip config and the real sheet are the subject. A stubbed
 * config would let these pass against any chip set at all.
 */

const router = { replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() };
let params = {};

// MEH-819: ProducersClient now mounts EnSearchNotice, which pulls LanguageToggle
// -> @/i18n/navigation -> next-intl's createNavigation, which imports
// next/navigation for real and fails under the partial mocks in this file.
// Stubbed here; the notice's own contract lives in EnSearchNotice.test.jsx and
// its mount on /producers is pinned in ProducersClientSearch.test.jsx.
// MEH-2767: the chip gate counts the unfiltered snapshot hook; see the helper.
import { setCatalogSnapshot } from "./helpers/catalog-snapshot";
vi.mock("@/lib/use-catalog-snapshot", async () =>
  (await import("./helpers/catalog-snapshot")).catalogSnapshotMock);
vi.mock("@/components/EnSearchNotice", () => ({ default: () => null }));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useSearchParams: () => ({
    get: (k) => (k in params ? params[k] : null),
    getAll: (k) => (k in params ? [params[k]] : []),
  }),
}));
// The empty-results chips (no search needed since PR 6984) call t.has via categoryLabel.
vi.mock("next-intl", () => ({
  useLocale: () => "he",
  useTranslations: (s) => Object.assign((k) => (s ? `${s}.${k}` : k), { has: () => false }),
}));
vi.mock("next/link", () => ({ default: ({ children, href }) => <a href={href}>{children}</a> }));
// MEH-4088: the localized Link and router, stubbed so the map link's touch
// handler is reachable and its prefetch lands on the router spy above.
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, prefetch: _p, ...rest }) => <a href={href} {...rest}>{children}</a>,
  useRouter: () => router,
  usePathname: () => "/producers",
}));
vi.mock("@phosphor-icons/react", () => ({
  Info: () => null, // the ⓘ beside an option that has an explanation (FilterOption.jsx)
  ShoppingBagOpen: () => null, // MEH-3080: the surprise-bag sign (SearchOffers.jsx)
  // MEH-2827 PR 4: the «המליצו על בית עסק» links in the empty states.
  ArrowLeft: (p) => <span {...p} />,
  ShoppingBag: (p) => <span {...p} />, // MEH-4000: site_orders chip icon
  CalendarCheck: (p) => <span {...p} />, // MEH-4475: open_saturday chip icon
  PersonSimpleWalk: (p) => <span {...p} />, // 15/12: pickup (lib/fulfillment-icons.js)
  Ticket: (p) => <span {...p} />,
  ChalkboardTeacher: (p) => <span {...p} />,
  Crosshair: (p) => <span {...p} />,
  // MEH-2131: the open-now chip's leading glyph (lib/chip-icons.js). Absent
  // here, the whole suite dies at import with "No \"Clock\" export is defined".
  Clock: (p) => <span {...p} />,
  // Glyphs of the filter row (MEH-2186).
  // This mock is enumerated by hand (a Proxy dereferences the JSX runtime at
  // import time), so a glyph the component imports and this list omits kills
  // the whole file at import with 'No "X" export is defined' — the same trap
  // the MEH-2131 note above records.
  CalendarBlank: (p) => <span {...p} />,
  // MEH-3824: the offer-switch glyphs (lib/chip-icons.js).
  Basket: (p) => <span {...p} />,
  UsersThree: (p) => <span {...p} />,
  CookingPot: (p) => <span {...p} />,
  CaretUp: (p) => <span {...p} />,
  X: (p) => <span {...p} />,
  Faders: (p) => <span {...p} />,
  MagnifyingGlass: (p) => <span {...p} />,
  MapPin: (p) => <span {...p} />,
  MapTrifold: (p) => <span {...p} />,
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
  Check: (p) => <span {...p} />, // MEH-2598: lit promoted chip
  Certificate: (p) => <span {...p} />,
  GrainsSlash: (p) => <span {...p} />,
  Barn: (p) => <span {...p} />,
  Medal: (p) => <span {...p} />,
  HandHeart: (p) => <span {...p} />,
  DropSlash: (p) => <span {...p} />,
  FlowerTulip: (p) => <span {...p} />,
}));
vi.mock("@/components/CategoryIcons", () => {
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
// The row keeps its stand-in: what matters here is WHICH chips ProducersClient
// hands it, not how it paints them.
vi.mock("@/components/ChipScrollRow", () => ({
  default: ({ chips = [], onChipClick, variant }) => (
    <div data-testid={`chip-row-${variant}`}>
      {chips.map((c) => (
        <button key={c.key} data-testid={`row-chip-${c.key}`} onClick={() => onChipClick(c.key)}>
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
let historyReturn = false;
vi.mock("@/lib/route-memory", async (actual) => ({ ...(await actual()), consumeHistoryReturn: () => historyReturn }));
vi.mock("@/lib/api", () => ({
  default: {
    get: vi.fn(() => Promise.resolve({ data: [], headers: { "x-total-count": "0" } })),
  },
}));

/** `n` plain producers — no order_window, no diet flags, so the MEH-1881 and
 *  MEH-1934 runtime gates stay CLOSED and only the ungated axes are offered. */
// MEH-4237: verified and kosher are gated at 1 now, so the first business
// carries both, or the sheet would rightly hide them.
const CERTIFIED = { verification_tier: "verified", has_current_kashrut: true };
const items = (n) =>
  Array.from({ length: n }, (_, i) => ({
    id: `p${i}`,
    name: `עסק ${i}`,
    categories: [],
    ...(i === 0 ? CERTIFIED : {}),
  }));

// MEH-2767: the gate counts the snapshot — make it the rendered fixture.
const props = (initialItems) => (setCatalogSnapshot(initialItems), propsBase(initialItems));
const propsBase = (initialItems) => ({
  initialItems,
  initialTotal: initialItems.length,
  initialPage: 1,
  totalPages: 1,
  perPage: 12,
});

const TRIGGER = () => screen.getByTestId("producers-filters-button");
// The panel holds its choices until their numbers come (lib/use-facet-counts.js
// useHoldChoices), so opening it is awaited.
const openSheet = async () => {
  const btn = TRIGGER();
  if (btn.getAttribute("aria-expanded") !== "true") fireEvent.click(btn);
  await waitFor(() => expect(screen.queryByTestId("filter-sheet-choices-pending")).toBeNull());
};

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  params = {};
  historyReturn = false;
  window.sessionStorage.clear();
  router.replace.mockClear();
});

// MEH-4239: Back brings the rows from this tab's memory without asking the
// server, so the panel must learn the list's filters from the restore itself.
describe("the panel's numbers after Back to a filtered list", () => {
  it("are counted over the restored list, not over every business", async () => {
    const { default: api } = await import("@/lib/api");
    api.get.mockClear();
    params = { kosher: "1" };
    window.history.replaceState(null, "", "/?kosher=1");
    historyReturn = true;
    window.sessionStorage.setItem("list-return:producers", JSON.stringify({
      // guard-ok: "just now" compared with the same clock a moment later, true at any hour
      href: "/?kosher=1", y: 0, at: Date.now(), pages: { items: items(1), nextPage: 2, hasMore: false, total: 1 },
    }));
    render(<ProducersClient {...props(items(3))} />);
    await openSheet();
    await waitFor(() => expect(api.get.mock.calls.some(([, o]) => o?.params?.facets)).toBe(true));
    const [, { params: asked }] = api.get.mock.calls.find(([, o]) => o?.params?.facets);
    expect(asked).toMatchObject({ kosher: true });
  });
});

describe("MEH-1862 — attribute axes move into the sheet", () => {
  it("renders NO attribute chip on the surface — the row is gone", () => {
    render(<ProducersClient {...props(items(3))} />);
    // Numeric absence assertion, not "the row looks shorter": every attribute
    // key must be off the toggle row. The city chip is checked separately below.
    const onSurface = PRODUCERS_CHIPS_CONFIG.filter((c) =>
      screen.queryByTestId(`row-chip-${c.key}`),
    );
    expect(onSurface).toEqual([]);
  });

  it("keeps the city chip ON the surface — it is a picker, not an attribute", () => {
    render(<ProducersClient {...props(items(3))} />);
    // Tapping it opens the LocationModal rather than toggling a boolean, and it
    // is the precondition for the delivery-day row below it (MEH-1825). Burying
    // it in the attribute sheet would strand both.
    expect(screen.getByTestId("row-chip-city")).toBeTruthy();
  });

  it("the panel holds «מתי?» first and the city, and asks no weekday", async () => {
    render(<ProducersClient {...props(items(3))} />);
    await openSheet();
    const location = within(screen.getByTestId("producers-location-filters"));
    const city = location.getByRole("combobox");
    expect(location.queryByTestId("delivery-day-chip")).not.toBeInTheDocument();
    fireEvent.change(city, { target: { value: "חיפה" } });
    fireEvent.keyDown(city, { key: "Enter" });
    expect(new URLSearchParams(window.location.search).get("city")).toBe("חיפה");
    expect(new URLSearchParams(window.location.search).has("delivery_days")).toBe(false);
    const dates = within(screen.getByRole("dialog")).getByTestId("order-date");
    expect(dates.compareDocumentPosition(screen.getByTestId("chip-kosher")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(location.getByRole("button", { name: "search.city_search.clear_aria" }));
    expect(new URLSearchParams(window.location.search).has("city")).toBe(false);
  });

  it("offers every gated-open attribute inside the sheet", async () => {
    render(<ProducersClient {...props(items(3))} />);
    await openSheet();
    // The ungated axes. MEH-2767: the diet axes and grass_fed are count-gated
    // now (one rule on every surface), and this fixture carries no markings,
    // so they are asserted in surfaceParity.test.js / the gate specs instead.
    for (const key of ["kosher", "verified"]) {
      expect(screen.getByTestId(`chip-${key}`)).toBeTruthy();
    }
  });

  it("toggling inside the sheet writes the same URL param the row wrote", async () => {
    render(<ProducersClient {...props(items(3))} />);
    await openSheet();
    fireEvent.click(screen.getByTestId("chip-kosher"));
    expect(new URLSearchParams(window.location.search).get("kosher")).toBe("1");
  });

  it("counts active attribute filters on the trigger", () => {
    params = { kosher: "1", vegan: "1" };
    render(<ProducersClient {...props(items(3))} />);
    expect(TRIGGER().textContent).toContain("2");
  });

  it("does not count the city in the badge — it is not in the sheet", () => {
    // A city picked elsewhere carries its own visible state; folding it into the
    // attribute count would report a filter the sheet cannot show or clear.
    params = { city: "חיפה", kosher: "1" };
    render(<ProducersClient {...props(items(3))} />);
    expect(TRIGGER().textContent).toContain("1");
  });
});

describe("MEH-1862 — the threshold that was dropped", () => {
  it("offers the attribute axes at ONE producer — no inventory gate", async () => {
    // THE DISCRIMINATING CASE for the decision itself. Against the card as
    // written (FILTER_UI_THRESHOLD = 15, row absent below it) there would be no
    // trigger to click at all and this fails outright. It is the whole reason
    // the ticket shipped differently from its spec, so it is pinned here rather
    // than left to the prose on the card.
    render(<ProducersClient {...props(items(1))} />);
    expect(TRIGGER()).toBeTruthy();
    await openSheet();
    expect(screen.getByTestId("chip-kosher")).toBeTruthy();
  });

  it("keeps a deep-linked filter reachable at one producer", async () => {
    // The card's own worry, and the reason it carved out deep links even under
    // the threshold: a visitor arriving on ?gluten_free=1 must be able to SWITCH
    // IT OFF. With no threshold this holds by construction rather than by carve-out.
    params = { gluten_free: "1" };
    render(<ProducersClient {...props(items(1))} />);
    await openSheet();
    const chip = screen.getByTestId("chip-gluten_free");
    expect(chip.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(chip);
    expect(new URLSearchParams(window.location.search).get("gluten_free")).toBeNull();
  });
});

describe("MEH-1862 — intra-group order", () => {
  it("puts open_for_orders_now LAST in the service group, not first", async () => {
    // Found by the different-model reviewer, not by the maker, and missed by the
    // group guards below — those assert group MEMBERSHIP and say nothing about
    // order, so the defect shipped green through a full suite.
    //
    // FilterSheet sorts the service group by an explicit verified → has_delivery
    // list. `open_for_orders_now` is not on that list, and the original
    // comparator used the raw `indexOf` difference: -1 for the untracked key
    // minus 0 for `verified` is negative, so it sorted FIRST. That inverts
    // producer-filters.js:118-120, which places the chip last deliberately —
    // "it reads as a refinement of the durable attributes above rather than as
    // a peer of them".
    //
    // Deep-linked so the MEH-1881 coverage gate's carve-out force-shows the chip
    // with an empty catalog; without the param it is correctly absent and this
    // case would assert nothing.
    params = { open_for_orders_now: "1" };
    render(<ProducersClient {...props(items(1))} />);
    await openSheet();
    const service = ["verified", "has_delivery", "open_for_orders_now"]
      .map((key) => ({ key, el: screen.queryByTestId(`chip-${key}`) }))
      .filter((r) => r.el);
    expect(service.map((r) => r.key)).toEqual([
      "verified",
      "has_delivery",
      "open_for_orders_now",
    ]);
    // Order in the array above is only the lookup order — assert the DOM's.
    const domOrder = service
      .sort((a, b) =>
        a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
      )
      .map((r) => r.key);
    // MEH-3080 (22/12): «מתי?» (open now) → «איך מזמינים ומקבלים» → «מקור ואיכות».
    expect(domOrder).toEqual(["open_for_orders_now", "has_delivery", "verified"]);
  });
});

describe("MEH-1862 — the /map surface is not disturbed", () => {
  it("files every shared axis under the same group on both surfaces", () => {
    // The group metadata is duplicated by design (producer-filters.js explains
    // why it is not derived from TOGGLE_CHIPS at runtime). This is the guard
    // that pays for that choice: the two copies cannot disagree silently.
    const mapGroup = Object.fromEntries(TOGGLE_CHIPS.map((c) => [c.key, c.group]));
    const shared = withChipGroups(PRODUCERS_CHIPS_CONFIG).filter((chip) => mapGroup[chip.key]);
    // These established axes must exist on both surfaces. An intersection
    // alone hides the loss of one shared axis even when others remain.
    expect(shared.map((chip) => chip.key)).toEqual(
      expect.arrayContaining(["vegan", "vegetarian", "gluten_free", "lactose_free", "no_added_sugar", "verified", "has_delivery"]),
    );
    for (const chip of shared) {
      expect(`${chip.key}:${chip.group}`).toBe(`${chip.key}:${mapGroup[chip.key]}`);
    }
  });

  it("gives every /producers axis a real group — none falls through", () => {
    // withChipGroups defaults an unknown key to "service" so a new chip stays
    // reachable. That fallback must never be the actual answer: a chip added to
    // the config without a group would land in the wrong section silently.
    const grouped = withChipGroups(PRODUCERS_CHIPS_CONFIG);
    const diet = grouped.filter((c) => c.group === "diet").map((c) => c.key);
    // The five diet axes are the ones a fallback would visibly swallow.
    // MEH-2047 withdrew a sixth (low_carb) with the claim itself.
    // MEH-1508 chunk 3ב-2 added the two 100% axes; MEH-2677 removed them
    // again (badge-only, one chip per diet).
    expect(diet).toEqual([
      "vegan",
      "vegetarian",
      "gluten_free",
      "lactose_free",
      "no_added_sugar",
    ]);
  });
});

// MEH-2569: «סינון», the city chip and the day chip were three controls on
// two rows; they are one row now, as on home (MEH-2537). Order is the
// contract: the trigger leads (inline-start), then city, then day.
describe("MEH-4088 — the map link loads /map on intent, not on render", () => {
  it("rendering prefetches nothing; a touch on «הצגה במפה» prefetches /map", () => {
    router.prefetch.mockClear();
    render(<ProducersClient {...props(items(3))} />);
    expect(router.prefetch).not.toHaveBeenCalled();
    fireEvent.touchStart(screen.getByTestId("producers-map-link"));
    expect(router.prefetch).toHaveBeenCalledTimes(1);
    expect(String(router.prefetch.mock.calls[0][0])).toMatch(/\/map/);
  });
});

describe("MEH-2569 — one filter row on /producers", () => {
  it("puts the trigger and the city chip in ONE row, trigger first; the date is in the panel", () => {
    render(<ProducersClient {...props(items(3))} />);
    const row = screen.getByTestId("producers-filter-row");
    const trigger = TRIGGER();
    const city = screen.getByTestId("row-chip-city");
    for (const el of [trigger, city]) expect(row.contains(el)).toBe(true);
    const follows = (a, b) =>
      !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(trigger, city)).toBe(true);
    expect(screen.queryByTestId("order-date")).toBeNull();
  });

  it("the row is a sideways rail that does not rubber-band (MEH-2574)", () => {
    render(<ProducersClient {...props(items(3))} />);
    const cls = screen.getByTestId("producers-filter-row").className.split(/\s+/);
    expect(cls).toContain("overflow-x-auto");
    expect(cls).toContain("overscroll-x-none");
  });

  it("the trigger's wrapper is sticky below lg, so it stays put while the rail scrolls", () => {
    render(<ProducersClient {...props(items(3))} />);
    // MEH-3075: the wrapper is the rail child that holds the trigger.
    const lead = [...screen.getByTestId("producers-filter-row").children].find((c) => c.contains(TRIGGER()));
    expect(lead).toBeTruthy();
    expect(lead.className.split(/\s+/)).toContain("sticky");
    // The city chip's ChipScrollRow root is `relative`; without a z-index the
    // later positioned sibling paints over the sticky trigger as it scrolls.
    expect(lead.className.split(/\s+/)).toContain("z-10");
  });
});

describe("MEH-2598 — the shared promoted service trio (one row on all three surfaces)", () => {
  const promoted = () =>
    screen
      .queryAllByTestId(/^producers-promoted-chip-/)
      .map((el) => el.getAttribute("data-testid").replace("producers-promoted-chip-", ""));

  it("renders משלוח · איסוף עצמי between «סינון» and the city chip; on_site gated off", () => {
    render(<ProducersClient {...props(items(3))} />);
    expect(promoted()).toEqual(["has_delivery", "pickup_points"]);
    const order = [
      TRIGGER(),
      screen.getByTestId("producers-promoted-chip-has_delivery"),
      screen.getByTestId("producers-promoted-chip-pickup_points"),
      screen.getByTestId("row-chip-city"),
    ];
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  // MEH-4222 (Sapir 03/12): the store chip left; «איסוף עצמי» covers a
  // walk-in store, so five stores add no third chip.
  it("five walk-in stores add no store chip — «איסוף עצמי» covers them", () => {
    const rows = items(5).map((p) => ({ ...p, sells_on_site: true }));
    render(<ProducersClient {...props(rows)} />);
    expect(promoted()).toEqual(["has_delivery", "pickup_points"]);
  });

  it("a lit promoted chip is not counted on «סינון» nor repeated as a tag", () => {
    render(<ProducersClient {...props(items(3))} />);
    fireEvent.click(screen.getByTestId("producers-promoted-chip-has_delivery"));
    expect(screen.getByTestId("producers-promoted-chip-has_delivery").getAttribute("aria-pressed")).toBe("true");
    expect(TRIGGER().textContent).not.toMatch(/\d/);
  });
});

describe("MEH-2598 — «הצגה במפה» carries the active filters", () => {
  const mapLink = () => screen.getByTestId("producers-map-link");

  it("is a bare /map link when no filter is on", () => {
    render(<ProducersClient {...props(items(3))} />);
    expect(mapLink().getAttribute("href")).toBe("/map");
  });

  it("follows the chips as they toggle", () => {
    render(<ProducersClient {...props(items(3))} />);
    fireEvent.click(screen.getByTestId("producers-promoted-chip-has_delivery"));
    expect(mapLink().getAttribute("href")).toBe("/map?has_delivery=1");
  });
});

// MEH-3075 (Sapir 13/11): below lg ONE chip row — «סינון», the categories, then
// the service / city / day chips — and that row stays under the header while
// the list scrolls. «הצגה במפה» carries the category groups and the city.
describe("MEH-3075 — one sticky filter row on the phone, and a map link that keeps the filters", () => {
  const DAIRY = { id: 7, name: "חלב וגבינות", slug: "dairy", requires_license: false };
  const withDairy = (n) => items(n).map((p) => ({ ...p, categories: [DAIRY] }));
  const serveCategories = async () => {
    const { default: api } = await import("@/lib/api");
    api.get.mockImplementation((url) =>
      Promise.resolve(
        url === "/categories"
          ? { data: [DAIRY], headers: {} }
          : { data: [], headers: { "x-total-count": "0" } },
      ),
    );
  };

  it("puts the category chips INSIDE the filter rail, in /map's order «סינון» → categories → services, with no CSS reorder", async () => {
    await serveCategories();
    render(<ProducersClient {...props(withDairy(3))} />);
    const cats = await screen.findByTestId("producers-category-row");
    const rail = screen.getByTestId("producers-filter-row");
    expect(rail.contains(cats)).toBe(true);
    const follows = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    // DOM order IS the visual and tab order at every width (VisualOrderGuard).
    expect(follows(TRIGGER(), cats)).toBe(true);
    expect(follows(cats, screen.getByTestId("producers-promoted-chip-has_delivery"))).toBe(true);
    const lead = [...rail.children].find((c) => c.contains(TRIGGER()));
    expect(lead.className).not.toMatch(/order-/);
    // The rail scrolls below lg (shrink-0); lg+ the block fills the first line.
    const cc = cats.className.split(/\s+/);
    expect(cc).toEqual(expect.arrayContaining(["shrink-0", "lg:flex-1", "lg:min-w-0"]));
    // lg+ a full-basis break sends the service chips to their own line.
    const brk = screen.getByTestId("producers-filter-row-break");
    expect(brk.className.split(/\s+/)).toContain("lg:basis-full");
    expect(follows(cats, brk) && follows(brk, screen.getByTestId("producers-promoted-chip-has_delivery"))).toBe(true);
    // The micro-label is for screen readers only.
    expect(screen.getByTestId("producers-category-label").className.split(/\s+/)).toContain("sr-only");
  });

  it("the filter bar itself is sticky on tablet only and keeps its phone wrapper", () => {
    render(<ProducersClient {...props(items(3))} />);
    const bar = screen.getByTestId("producers-filter-bar");
    expect(bar.contains(screen.getByTestId("producers-filter-row"))).toBe(true);
    const cls = bar.className.split(/\s+/);
    expect(cls).toEqual(expect.arrayContaining(["md:max-lg:sticky", "md:max-lg:top-[var(--chrome-top,82px)]", "bg-background"]));
    // Plain flow at lg+: no unprefixed sticky.
    expect(cls).not.toContain("sticky");
    expect(screen.getByTestId("producers-sticky-controls")).toContainElement(bar);
  });

  it("«הצגה במפה» carries the category group, and the city as a delivery question", async () => {
    await serveCategories();
    params = { category: "7", city: "חדרה" };
    render(<ProducersClient {...props(withDairy(3))} />);
    await screen.findByTestId("producers-category-row");
    const href = screen.getByTestId("producers-map-link").getAttribute("href");
    const sp = new URLSearchParams(href.split("?")[1]);
    expect(sp.getAll("category_group")).toEqual(["dairy"]);
    expect(sp.get("city")).toBe("חדרה");
    expect(sp.get("city_intent")).toBe("delivery");
    expect(sp.getAll("category")).toEqual(["7"]);
    // Sapir 15/12: the map floats at the bottom centre, not in the results row.
    const results = screen.getByTestId("producers-control-line");
    expect(results).not.toContainElement(screen.getByTestId("producers-map-link"));
    expect(screen.getByTestId("producers-map-link")).toHaveAttribute("data-floating-map");
    expect(screen.getByRole("heading", { level: 1 })).toHaveClass("max-md:sr-only");
  });

  it("keeps just the view actions when a category alone is active", () => {
    params = { category: "7" };
    render(<ProducersClient {...props(items(3))} />);
    const toolbar = screen.getByTestId("producers-results-toolbar");
    expect(screen.getByTestId("producers-filter-bar")).not.toContainElement(toolbar);
    const stack = screen.getByTestId("producers-sticky-controls");
    expect(stack).toHaveClass("max-md:sticky");
    // Sapir 22/12: the count line scrolls with the cards; only the rows above it stay pinned.
    expect(stack).not.toContainElement(toolbar);
    expect(stack).toContainElement(screen.getByTestId("producers-filter-bar"));
    expect(toolbar).not.toContainElement(screen.getByTestId("producers-map-link"));
    expect(toolbar).toContainElement(screen.getByTestId("producers-sort"));
    expect(screen.queryByTestId("producers-clear-all")).not.toBeInTheDocument();
    expect(screen.queryByTestId("producers-active-refinements")).not.toBeInTheDocument();
  });

  it("carries committed text to the map and keeps the search heading", () => {
    params = { q: "גבינה" };
    render(<ProducersClient {...props(items(3))} />);
    const link = screen.getByTestId("producers-map-link");
    expect(new URL(link.href).searchParams.get("q")).toBe("גבינה");
    // 15/12 (Baymard): the query is shown once, in the search field; the
    // heading says these are search results without repeating it.
    const h1 = screen.getByRole("heading", { level: 1 });
    expect(h1).toHaveTextContent("producers.title.search_results");
    expect(h1).not.toHaveTextContent("גבינה");
  });
});

// MEH-4074: the date is one of the panel's own choices and is counted on its
// button, so the panel's «ניקוי הכל» clears it, as on home and the map.
describe("«ניקוי הכל» in the panel and the date", () => {
  it("clears the date and keeps the city", async () => {
    // eslint-disable-next-line no-restricted-syntax -- the test's own date, on the clock the hook reads; nothing is hydrated here
    const today = israelToday(); // guard-ok: the page's own clock, a valid date at any hour
    params = { city: "חיפה", available_on: today, kosher: "1" };
    render(<ProducersClient {...props(items(3))} />);
    await openSheet();
    for (const button of screen.getAllByRole("button", { name: "filters.sheet.clear" })) fireEvent.click(button);
    const url = new URLSearchParams(window.location.search);
    expect(url.has("available_on")).toBe(false);
    expect(url.has("kosher")).toBe(false);
    expect(url.get("city")).toBe("חיפה");
  });
});
