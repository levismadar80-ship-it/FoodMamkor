import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useHomePage } from "@/lib/use-home-page";
import api from "@/lib/api";
// MEH-1774: read-only import — the round-trip guard below asserts against the
// SAME array ProducersClient.initChipsFromParams iterates, which is what makes
// `?<chip.key>=1` correct for every key by construction rather than by luck.
import { FILTER_AXES } from "@/lib/filter-taxonomy";
import { CHIPS_CONFIG, GATED_DIET_KEYS } from "@/lib/producer-filters";
import { trackEvent } from "@/lib/analytics";

// MEH-1083 (MEH-1077 DISC-02): the homepage chip row renders the CHIPS_CONFIG
// chips and buildChipParams sends them to the API, but updateURL serialized
// only kosher/organic/delivery/verified and mount-init read the same 4 — so
// gluten_free/vegan/lactose_free filtered results without ever reaching the
// URL, and a shared/refreshed URL silently dropped them. These tests pin the
// round-trip: toggle → URL param, and deep-link → hydrated chip state.
// MEH-1259: the "organic" chip was removed (self-declared → not a public
// filter). MEH-1438: the "vegetarian" chip was added — the set is now 7 keys.

const router = { replace: vi.fn(), push: vi.fn() };

vi.mock("next/navigation", () => ({
  useRouter: () => router,
}));
// MEH-1774: the chip deep-link pushes through the LOCALE-AWARE router, so the
// assertions below watch this one — a bare next/navigation push would drop an
// /en session (localePrefix "as-needed").
const localeRouter = { replace: vi.fn(), push: vi.fn() };
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children, prefetch, ...p }) => <a href={typeof href === "string" ? href : href?.pathname} {...p}>{children}</a>, 
  useRouter: () => localeRouter,
}));
vi.mock("@/lib/analytics", () => ({ trackEvent: vi.fn() }));
vi.mock("next-intl", () => ({
  useTranslations: () => (k) => k,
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
  router.replace.mockClear();
  api.get.mockClear();
  window.sessionStorage.clear();
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
});

// MEH-1774: home chips stopped filtering in place — a tap deep-links to
// /producers. The two tests that used to pin toggle→home-URL serialization are
// replaced by the round-trip contract below; the hydration tests further down
// are UNCHANGED, because home's reading of its own params is out of scope here
// (MEH-1083) and still works.
describe("homepage attribute chips → /producers deep-link (MEH-1774)", () => {
  it("every CHIPS_CONFIG key emits ?key=1 — the literal string the listing reads", () => {
    const { result } = renderHook(() => useHomePage());
    for (const chip of CHIPS_CONFIG) {
      localeRouter.push.mockClear();
      act(() => result.current.navigateToChip(chip.key));
      const [href] = localeRouter.push.mock.calls[0];
      expect(href).toBe(`/producers?${chip.key}=1`);
      // The whole point: ProducersClient tests `get(key) === "1"`, so a boolean
      // `true` (what buildChipParams emits) would leave the chip dark on arrival
      // with no error. Assert the VALUE, parsed the way the listing parses it.
      expect(new URL(href, "http://x").searchParams.get(chip.key)).toBe("1");
    }
    // MEH-1934: 7 → 9 (no_added_sugar + low_carb); MEH-2047: 9 → 8 (low_carb
    // withdrawn); MEH-2130: 8 → 9 (pickup_points). This number is NOT here to
    // be bumped — it is the leak detector, and it caught exactly this change
    // putting two chips onto the home row, because CHIPS_CONFIG is shared with
    // /producers. So the count is asserted TOGETHER with the gate: every
    // shared chip must be either a deliberately-ungated one or declared in
    // GATED_DIET_KEYS. Bumping the number alone fails the second half.
    //
    // MEH-2130 satisfies that second half explicitly rather than by editing a
    // number: `pickup_points` joins UNGATED below because it is an EXISTING
    // axis being exposed on more surfaces, not a new axis awaiting data. Its
    // data is the pickup / market_stand location rows owners already create in
    // LocationsEditor — the same rows /map has filtered on since MEH-2046 — so
    // a data gate here would hide a filter that already works one surface over.
    // The MEH-1934 gate exists for axes whose catalog coverage is genuinely
    // unknown; that is not this one.
    // MEH-1508 chunk 3ב-2: 11 → 13 (vegan_all + vegetarian_all); MEH-2677: back
    // to 11 — both left the filter (badge-only).
    // MEH-2767: 11 → 12 (grass_fed reaches home + /producers). Gated, so it
    // satisfies the second half through GATED_DIET_KEYS, and the four older
    // diet axes moved out of UNGATED into it (one rule on every surface).
    // MEH-4379: 12 → 16, the four kosher refinements. Ungated on purpose: the
    // sheet draws them only under «כשרות מאומתת» while it is on (UNGATED).
    // MEH-4368: 16 → 24, the eight «סגנון מטבח» styles, each count-gated at 1.
    expect(CHIPS_CONFIG).toHaveLength(56); // MEH-4821: + 7 allergens (ONE list of 14, backend/app/allergens.py); MEH-4467: + 12 (3 gated, 7 allergens and 2 prices by the panel's counts); MEH-4074: + free_delivery; MEH-4476: + no_kashrut_certificate; MEH-4475: + open_saturday (gated); MEH-2598: + on_site; MEH-4000: + site_orders (gated); MEH-4222: − on_site
    const UNGATED = [
      "kosher", "has_delivery", "verified",
      "pickup_points",  // MEH-2130 — see the note above
      "free_delivery",  // MEH-4074: gated at 1, on the delivery terms
      // MEH-4379: shown only under their parent, never on a row of their own.
      "kosher_mehadrin", "kashrut_dairy", "kashrut_meat", "kashrut_parve",
    ];
    // MEH-2131: `open_for_orders_now` reaches the home row and IS gated — but
    // by its own guard (`openNowChipVisible`, coverage + zero-result), not by
    // GATED_DIET_KEYS, which is the diet-coverage list. Listing it here would
    // claim it is ungated, which is false; the exemption is named instead so
    // the leak detector still fails on a genuinely ungated new chip.
    // MEH-4467: `gate: "facet"` axes are gated by FilterSheet, on the server's counts.
    const byCounts = CHIPS_CONFIG.map((c) => c.key).filter((key) => FILTER_AXES[key].gate === "facet");
    expect(byCounts).toHaveLength(16); // 14 allergens and 2 prices
    const GATED_ELSEWHERE = ["open_for_orders_now", ...byCounts];
    for (const chip of CHIPS_CONFIG) {
      expect(
        UNGATED.includes(chip.key) ||
          GATED_DIET_KEYS.includes(chip.key) ||
          GATED_ELSEWHERE.includes(chip.key),
        `${chip.key} is on the shared home row but is neither a pre-MEH-1934 chip nor gated`,
      ).toBe(true);
    }
  });

  it("has_delivery deep-links as ?has_delivery=1, NOT home's legacy ?delivery=1", () => {
    const { result } = renderHook(() => useHomePage());
    localeRouter.push.mockClear();
    act(() => result.current.navigateToChip("has_delivery"));
    const [href] = localeRouter.push.mock.calls[0];
    expect(href).toBe("/producers?has_delivery=1");
    expect(href).not.toContain("delivery=1&");
    expect(new URL(href, "http://x").searchParams.get("delivery")).toBeNull();
  });

  it("emits home_chip_navigate and leaves the home URL alone", () => {
    const before = window.location.search;
    const { result } = renderHook(() => useHomePage());
    act(() => result.current.navigateToChip("vegan"));
    expect(trackEvent).toHaveBeenCalledWith("home_chip_navigate", { chip: "vegan" });
    // No in-place filtering: home's own URL is untouched by the tap.
    expect(window.location.search).toBe(before);
  });

  it("deep-link ?vegan=1 hydrates the chip and the initial fetch", () => {
    window.history.replaceState(null, "", "/?vegan=1");
    const { result } = renderHook(() => useHomePage());
    expect(result.current.chips.vegan).toBe(true);
    const producersCall = api.get.mock.calls.find(([path]) => path === "/producers");
    expect(producersCall).toBeDefined();
    expect(producersCall[1].params).toMatchObject({ vegan: true });
  });

  it("deep-link ?vegetarian=1 hydrates the chip and the initial fetch (MEH-1438)", () => {
    window.history.replaceState(null, "", "/?vegetarian=1");
    const { result } = renderHook(() => useHomePage());
    expect(result.current.chips.vegetarian).toBe(true);
    const producersCall = api.get.mock.calls.find(([path]) => path === "/producers");
    expect(producersCall).toBeDefined();
    expect(producersCall[1].params).toMatchObject({ vegetarian: true });
  });

  it("deep-link with a legacy key (?kosher=1) still hydrates — no regression", () => {
    window.history.replaceState(null, "", "/?kosher=1");
    const { result } = renderHook(() => useHomePage());
    expect(result.current.chips.kosher).toBe(true);
  });
});

// MEH-1826: the deep-link carries the active location context, so arriving on
// /producers reproduces the state the user left rather than widening it
// (Baymard scope-jumping). The param NAMES are asserted against what
// ProducersClient actually hydrates — `city` + `delivery_days`
// (MEH-2036; was the singular `delivery_day` under MEH-1826) — NOT home's own
// `?day=` serializer name. That asymmetry is the whole risk: home's name would
// be well-formed, produce no error, and be silently ignored on arrival.
describe("chip deep-link carries delivery context (MEH-1826)", () => {
  /** Hydrate home with an active city (+ optional day) via its own URL names. */
  const withContext = (city, day) => {
    const p = new URLSearchParams();
    if (city) p.set("city", city);
    if (day) p.set("day", day);
    window.history.replaceState(null, "", `/?${p.toString()}`);
  };

  const pushedParams = () => {
    const [href] = localeRouter.push.mock.calls[0];
    return { href, params: new URL(href, "http://x").searchParams };
  };

  it("city + day active → both ride along under /producers' param names", () => {
    withContext("ירושלים", "שישי");
    const { result } = renderHook(() => useHomePage());
    localeRouter.push.mockClear();

    act(() => result.current.navigateToChip("has_delivery"));

    const { params } = pushedParams();
    expect(params.get("has_delivery")).toBe("1");
    expect(params.get("city")).toBe("ירושלים");
    expect(params.getAll("delivery_days")).toEqual(["שישי"]);
    // Home's own serializer name must NOT be what we emit — ProducersClient
    // reads `delivery_days` and would silently ignore `day`.
    expect(params.get("day")).toBeNull();
  });

  it("city active, no day → city only, and no empty delivery_days param", () => {
    withContext("ירושלים", null);
    const { result } = renderHook(() => useHomePage());
    localeRouter.push.mockClear();

    act(() => result.current.navigateToChip("kosher"));

    const { href, params } = pushedParams();
    expect(params.get("city")).toBe("ירושלים");
    expect(params.has("delivery_days")).toBe(false);
    expect(href).not.toContain("delivery_days=");
  });

  it("no city → URL byte-identical to before MEH-1826 (zero regression)", () => {
    const { result } = renderHook(() => useHomePage());
    localeRouter.push.mockClear();

    act(() => result.current.navigateToChip("has_delivery"));

    expect(pushedParams().href).toBe("/producers?has_delivery=1");
  });

  // The precondition mirror: a day cannot travel alone.
  it("day without a city is never carried", () => {
    window.history.replaceState(null, "", `/?day=${encodeURIComponent("שישי")}`);
    const { result } = renderHook(() => useHomePage());
    localeRouter.push.mockClear();

    act(() => result.current.navigateToChip("has_delivery"));

    const { href, params } = pushedParams();
    expect(params.has("delivery_days")).toBe(false);
    expect(params.has("city")).toBe(false);
    expect(href).toBe("/producers?has_delivery=1");
  });

  // MEH-2036: the SET travels, not just the first member.
  it("a multi-day selection rides along in full", () => {
    const p = new URLSearchParams();
    p.set("city", "ירושלים");
    p.append("day", "רביעי");
    p.append("day", "שישי");
    window.history.replaceState(null, "", `/?${p.toString()}`);
    const { result } = renderHook(() => useHomePage());
    localeRouter.push.mockClear();

    act(() => result.current.navigateToChip("has_delivery"));

    const { params } = pushedParams();
    expect(params.getAll("delivery_days")).toEqual(["רביעי", "שישי"]);
    expect(params.get("city")).toBe("ירושלים");
  });

  it("context rides along for ALL 56 chip keys, not just משלוח", () => {
    withContext("חיפה", "שלישי");
    const { result } = renderHook(() => useHomePage());

    for (const chip of CHIPS_CONFIG) {
      localeRouter.push.mockClear();
      act(() => result.current.navigateToChip(chip.key));
      const { params } = pushedParams();
      expect(params.get(chip.key)).toBe("1");
      expect(params.get("city")).toBe("חיפה");
      expect(params.getAll("delivery_days")).toEqual(["שלישי"]);
    }
    expect(CHIPS_CONFIG).toHaveLength(56); // MEH-4821: + 7 allergens (ONE list of 14, backend/app/allergens.py); MEH-4467; MEH-4074: + free_delivery; MEH-4476, MEH-4475, MEH-4368, MEH-4379, MEH-4222, MEH-4000, MEH-1934, MEH-2047, MEH-2130, MEH-2131, MEH-2598, MEH-1508, MEH-2677, MEH-2767
  });
});
