import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act, cleanup } from "@testing-library/react";

// SectionAnchorNav — the sticky section anchor-nav on the producer page.
// Three behaviours, each asserted on the real component / real gate function:
//   1. data-gating: a pill exists exactly when its section is rendered
//      (parity against the REAL ProducerSections render, not a copy of its
//      conditions — a drift between the two goes red here).
//   2. aria-current follows the IntersectionObserver-reported section.
//   3. prefers-reduced-motion → scrollIntoView behavior "auto", else "smooth".

vi.mock("next-intl", () => ({
  useTranslations: () => (key) => key,
  useFormatter: () => ({ dateTime: () => "" }),
  useLocale: () => "he",
}));
vi.mock("next/image", () => ({ default: (p) => <img alt={p.alt} src={p.src} /> }));
vi.mock("next/dynamic", () => ({ default: () => () => <div data-testid="minimap" /> }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(() => new Promise(() => {})) } }));
// MEH-2659: ProducerActivities (events + group buys) has its own test file.
vi.mock("@/app/[locale]/producer/[id]/components/ProducerActivities", () => ({ default: () => null }));
vi.mock("@/lib/cloudinary", async (importOriginal) => ({
  ...(await importOriginal()),
  optimizeCloudinary: (u) => u,
}));
// Hand-enumerated: every glyph ProducerSections + its children + the nav load.
vi.mock("@phosphor-icons/react", () => ({
  // MEH-3824: offer-switch icons (lib/chip-icons.js)
  Basket: () => null, ShoppingBagOpen: () => null,
  ShoppingBag: () => null, ShoppingCartSimple: () => null, // MEH-4000: site_orders chip icon
  CalendarCheck: () => null, // MEH-4475: open_saturday chip icon
  UsersThree: () => null,
  CalendarBlank: () => null,
  CookingPot: () => null,
  Leaf: () => <span />,
  // MEH-2654: ProducerSections now loads lib/chip-icons (diet glyphs on rows).
  SealCheck: () => <span />,
  Certificate: () => <span />,
  Carrot: () => <span />,
  GrainsSlash: () => <span />,
  Barn: () => <span />,
  Medal: () => <span />,
  HandHeart: () => <span />,
  DropSlash: () => <span />,
  Cube: () => <span />,
  Clock: () => <span />,
  PersonSimpleWalk: () => <span />,
  Storefront: () => <span />,
  CaretLeft: () => <span />,
  MapPin: () => <span />,
  WhatsappLogo: () => <span />,
  X: () => <span />,
  Phone: () => <span />,
  Globe: () => <span />,
  EnvelopeSimple: () => <span />,
  InstagramLogo: () => <span />,
  FacebookLogo: () => <span />,
  Receipt: () => <span />,
  CalendarCheck: () => <span />,
  CaretDown: () => <span />,
  // the nav's own glyphs
  Info: () => <span />,
  Package: () => <span />,
  Truck: () => <span />,
  ChatCircleText: () => <span />,
}));
vi.mock("@/components/DeliveryBlock", () => ({ default: () => <div data-testid="delivery" /> }));
vi.mock("@/components/ReviewsSection", () => ({ default: () => <div data-testid="reviews" /> }));
vi.mock("@/components/DirectoryDisclaimer", () => ({ default: () => <div /> }));
vi.mock("@/components/ReportButton", () => ({ default: () => <div /> }));
vi.mock("@/components/OwnerSectionEditLink", () => ({ default: () => null }));
vi.mock("@/components/ProducerCard", () => ({ default: () => null }));
vi.mock("@/components/public/RecipeCard", () => ({ default: () => null }));
vi.mock("@/components/FadeInSection", () => ({
  default: ({ children, ...rest }) => <section {...rest}>{children}</section>,
  REVEAL_PRESET: {},
}));

import ProducerSections from "@/app/[locale]/producer/[id]/components/ProducerSections";
import { getSectionNavItems } from "@/app/[locale]/producer/[id]/lib/section-nav";
import SectionAnchorNav from "@/components/SectionAnchorNav";

const t = (key) => key;
const itemsOf = (producer) => getSectionNavItems(producer, t, { today: "2026-12-23", locale: "he" });

const FULL = {
  id: 1,
  name: "חוות",
  slug: "x",
  description: "תיאור",
  products: [{ id: 9, name: "מוצר", image_url: null }],
  offers_delivery: true,
  delivery_areas: [{ id: 1, city: "עיר", min_order: 50, delivery_day: "שישי" }],
  has_physical_location: true,
  lat: 32,
  lng: 34,
  locations: [{ kind: "branch", is_primary: true, lat: 32, lng: 34, precision: "exact", id: 1 }],
  categories: [{ id: 1, name: "ירקות" }],
  // MEH-2634: the reviews pill is data-gated now, so a "full" producer must
  // actually have reviews for the four-pill expectation below to mean anything.
  reviews_count: 7,
  avg_rating: 4.6,
};

// No description, no products/signature, no delivery/pickup, no location row,
// no hours — only the always-rendered reviews wrapper survives.
const BARE = {
  id: 2,
  name: "חוות",
  slug: "y",
  description: "",
  products: [],
  offers_delivery: false,
  delivery_areas: [],
  has_physical_location: false,
  locations: [],
  categories: [],
};

// MEH-2634: BARE plus reviews. Keeps a MIXED case in the suite — exactly one
// pill, the reviews one — now that BARE itself yields none. Without it, the
// suite would only ever see all-four or none, and a gate that returned a
// constant would pass both.
const BARE_WITH_REVIEWS = { ...BARE, id: 3, reviews_count: 4, avg_rating: 4.1 };

function renderSections(producer) {
  return render(
    <ProducerSections
      producer={producer}
      events={[]}
      similarProducers={[]}
     
      reviewsContainerRef={{ current: null }}
      reviewsVisible={false}
    />,
  );
}

const pill = (id) => screen.queryByTestId(`section-nav-pill-${id}`);

describe("SectionAnchorNav — data gating", () => {

  // MEH-2634: `reviews` is the ONE id whose pill is deliberately narrower than
  // its anchor — the `#reviews` div is the lazy-load IO observation point and
  // always renders, while the pill is gated on reviews_count (section-nav.js
  // says why). So the biconditional holds for the other three, and for reviews
  // the direction this suite exists to protect — pill ⇒ anchor, i.e. never a
  // dead jump — is asserted on its own. Nothing is dropped: the reviews gate
  // gets its own count-driven cases below.
  const ONE_WAY_IDS = new Set(["reviews"]);

  it.each([
    ["full", FULL],
    ["bare", BARE],
    ["bare + reviews", BARE_WITH_REVIEWS],
    // One fact of the group is enough for its tab, whichever it is.
    ["store hours, no location", { ...BARE, id: 4, opening_hours: "Sun-Thu 09:00-17:00" }],
  ])("every gate agrees with the real ProducerSections render (%s producer)", (_, producer) => {
    const items = itemsOf(producer);
    const { container } = renderSections(producer);
    for (const item of items) {
      const rendered = !!container.querySelector(`#${item.id}`);
      if (ONE_WAY_IDS.has(item.id)) {
        // A shown pill must have somewhere to land; a rendered anchor need not
        // have a pill.
        if (item.show) expect({ id: item.id, rendered }).toEqual({ id: item.id, rendered: true });
      } else {
        expect({ id: item.id, show: item.show }).toEqual({ id: item.id, show: rendered });
      }
    }
  });

  it("the reviews pill follows reviews_count, not a constant", () => {
    const show = (p) => itemsOf(p).find((i) => i.id === "reviews").show;
    expect(show(BARE)).toBe(false);                 // 0 → no pill
    expect(show({ ...BARE, reviews_count: 0 })).toBe(false);
    expect(show({ ...BARE, reviews_count: 1 })).toBe(true);  // 1 → pill
    expect(show(FULL)).toBe(true);                  // many → pill
  });

  // Sapir 22/12: «מוצרים» leads; 23/12: the practical facts right after.
  it("covers the four sections, in page order", () => {
    expect(itemsOf(FULL).map((i) => i.id)).toEqual([
      "section-products",
      "section-info",
      "section-bio",
      "reviews",
    ]);
  });

  // MEH-2592: the pill order is read off the REAL render, so moving a section
  // on one side only goes red here instead of leaving the nav out of order.
  it("pill order matches the DOM order of the rendered sections", () => {
    const { container } = renderSections(FULL);
    const ids = itemsOf(FULL).map((i) => i.id);
    const domOrder = [...container.querySelectorAll(ids.map((id) => `#${id}`).join(","))].map((el) => el.id);
    expect(domOrder).toEqual(ids);
  });

  it("renders a pill per shown section and NO pill for an absent one", () => {
    // MEH-2634: BARE_WITH_REVIEWS, not BARE — the reviews pill is data-gated
    // now, so BARE shows no pills at all and this assertion needs the fixture
    // that still produces exactly one.
    render(<SectionAnchorNav items={itemsOf(BARE_WITH_REVIEWS)} ariaLabel="nav" />);
    expect(pill("section-products")).toBeNull();
    expect(pill("section-bio")).toBeNull();
    expect(pill("section-info")).toBeNull();
    expect(pill("reviews")).not.toBeNull();
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });

  it("a producer with nothing to show — reviews included — gets no pills", () => {
    const { container } = render(
      <SectionAnchorNav items={itemsOf(BARE)} ariaLabel="nav" />,
    );
    for (const id of ["section-bio", "section-products", "reviews", "section-info"]) {
      expect(pill(id)).toBeNull();
    }
    expect(screen.queryAllByRole("link")).toHaveLength(0);
    expect(container.querySelector("nav")).toBeNull();
  });

  it("renders all four pills for a full producer", () => {
    render(<SectionAnchorNav items={itemsOf(FULL)} ariaLabel="nav" />);
    expect(screen.getAllByRole("link")).toHaveLength(4);
  });

  it("renders nothing at all when no section is shown", () => {
    const { container } = render(
      <SectionAnchorNav items={[{ id: "a", label: "a", show: false }]} ariaLabel="nav" />,
    );
    expect(container.querySelector("nav")).toBeNull();
  });
});

describe("SectionAnchorNav — active section (aria-current)", () => {
  let ioCallback;
  let observed;
  beforeEach(() => {
    observed = [];
    vi.stubGlobal(
      "IntersectionObserver",
      vi.fn(function IO(cb) {
        ioCallback = cb;
        this.observe = (el) => observed.push(el);
        this.unobserve = vi.fn();
        this.disconnect = vi.fn();
      }),
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  function mountWithSections() {
    const items = [
      { id: "s-a", label: "A", show: true },
      { id: "s-b", label: "B", show: true },
      { id: "s-c", label: "C", show: false },
    ];
    return render(
      <>
        <SectionAnchorNav items={items} ariaLabel="nav" />
        <div id="s-a" />
        <div id="s-b" />
      </>,
    );
  }

  it("marks the first shown pill current before any intersection", () => {
    mountWithSections();
    expect(pill("s-a")).toHaveAttribute("aria-current", "true");
    expect(pill("s-b")).not.toHaveAttribute("aria-current");
  });

  it("observes exactly the rendered sections of the shown pills", () => {
    mountWithSections();
    expect(observed.map((el) => el.id).sort()).toEqual(["s-a", "s-b"]);
  });

  it("moves aria-current to the section the observer reports", () => {
    mountWithSections();
    const b = document.getElementById("s-b");
    const a = document.getElementById("s-a");
    act(() => {
      ioCallback([
        { target: a, isIntersecting: false },
        { target: b, isIntersecting: true },
      ]);
    });
    expect(pill("s-b")).toHaveAttribute("aria-current", "true");
    expect(pill("s-a")).not.toHaveAttribute("aria-current");
  });

  // MEH-3006: scrolling up from reviews into the recipes (a section with no
  // tab) left «ביקורות» underlined over the recipes.
  function placeSections({ a, b }) {
    const rect = ({ top, bottom }) => () => ({ top, bottom, left: 0, right: 0, width: 0, height: bottom - top });
    document.getElementById("s-a").getBoundingClientRect = rect(a);
    document.getElementById("s-b").getBoundingClientRect = rect(b);
  }

  it("no tab is current once the reader is past a tabbed section, in content with no tab", () => {
    mountWithSections();
    const b = document.getElementById("s-b");
    act(() => {
      ioCallback([{ target: b, isIntersecting: true }]);
    });
    expect(pill("s-b")).toHaveAttribute("aria-current", "true");
    // innerHeight 768 in jsdom → band top 192. A ended at 100 (above the
    // band), B starts at 900 (below it): the band sits in the untabbed gap.
    placeSections({ a: { top: -800, bottom: 100 }, b: { top: 900, bottom: 1600 } });
    act(() => {
      ioCallback([{ target: b, isIntersecting: false }]);
    });
    expect(pill("s-a")).not.toHaveAttribute("aria-current");
    expect(pill("s-b")).not.toHaveAttribute("aria-current");
  });

  it("back at the top of the page the first tab is current again", () => {
    mountWithSections();
    const b = observed.find((el) => el.id === "s-b");
    act(() => ioCallback([{ target: b, isIntersecting: true }]));
    placeSections({ a: { top: 400, bottom: 900 }, b: { top: 900, bottom: 1600 } });
    act(() => ioCallback([{ target: b, isIntersecting: false }]));
    expect(pill("s-a")).toHaveAttribute("aria-current", "true");
  });

  it("a jump to the top from content with no tab brings the first tab back", () => {
    mountWithSections();
    const b = observed.find((el) => el.id === "s-b");
    placeSections({ a: { top: -1500, bottom: -900 }, b: { top: -900, bottom: -100 } });
    act(() => ioCallback([{ target: b, isIntersecting: false }]));
    expect(pill("s-a")).not.toHaveAttribute("aria-current");
    // The newest observer now watches the first section alone.
    expect(observed.at(-1).id).toBe("s-a");
    act(() => ioCallback([{ target: observed.at(-1), isIntersecting: true }]));
    expect(pill("s-a")).not.toHaveAttribute("aria-current");
    act(() => ioCallback([{ target: observed.at(-1), isIntersecting: false }]));
    expect(pill("s-a")).toHaveAttribute("aria-current", "true");
  });

  it("a tabbed section still running through the band keeps its tab when nothing is reported in the band", () => {
    mountWithSections();
    const a = document.getElementById("s-a");
    const b = document.getElementById("s-b");
    act(() => {
      ioCallback([{ target: b, isIntersecting: true }]);
    });
    // Nothing in the band per the observer, but A started above the band and
    // ends below it: not a gap, so the last answer (B) stands.
    placeSections({ a: { top: -500, bottom: 600 }, b: { top: 900, bottom: 1600 } });
    act(() => {
      ioCallback([
        { target: a, isIntersecting: false },
        { target: b, isIntersecting: false },
      ]);
    });
    expect(pill("s-b")).toHaveAttribute("aria-current", "true");
  });

  it("a zero-height (not laid out) section is not read as 'ended above the band'", () => {
    mountWithSections();
    const a = document.getElementById("s-a");
    const b = document.getElementById("s-b");
    act(() => {
      ioCallback([{ target: a, isIntersecting: true }]);
    });
    // A runs through the band; B is an empty wrapper measuring 0/0.
    placeSections({ a: { top: -500, bottom: 600 }, b: { top: 0, bottom: 0 } });
    act(() => {
      ioCallback([
        { target: a, isIntersecting: false },
        { target: b, isIntersecting: false },
      ]);
    });
    expect(pill("s-a")).toHaveAttribute("aria-current", "true");
  });

  it("pills are keyboard-reachable links to their section id", () => {
    mountWithSections();
    expect(pill("s-a").tagName).toBe("A");
    expect(pill("s-a")).toHaveAttribute("href", "#s-a");
    expect(pill("s-a")).not.toHaveAttribute("tabindex", "-1");
  });
});

describe("SectionAnchorNav — prefers-reduced-motion", () => {
  let originalMatchMedia;
  beforeEach(() => {
    originalMatchMedia = window.matchMedia;
  });
  afterEach(() => {
    cleanup();
    window.matchMedia = originalMatchMedia;
  });

  function clickWith(reduce) {
    window.matchMedia = vi.fn((query) => ({
      matches: query.includes("prefers-reduced-motion") ? reduce : false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
    }));
    render(
      <>
        <SectionAnchorNav items={[{ id: "s-x", label: "X", show: true }]} ariaLabel="nav" />
        <div id="s-x" />
      </>,
    );
    const target = document.getElementById("s-x");
    target.scrollIntoView = vi.fn();
    fireEvent.click(pill("s-x"));
    return target.scrollIntoView;
  }

  it("reduced motion → instant jump (behavior: auto)", () => {
    const spy = clickWith(true);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toMatchObject({ behavior: "auto", block: "start" });
  });

  it("no preference → smooth scroll", () => {
    const spy = clickWith(false);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toMatchObject({ behavior: "smooth", block: "start" });
  });

  it("a click marks that pill current", () => {
    clickWith(false);
    expect(pill("s-x")).toHaveAttribute("aria-current", "true");
  });
});

// Design pass 2 (10/12): the admin edit page sticks the row below its own
// phone strip. The default must stay the site-header offset everywhere else.
describe("SectionAnchorNav — stickyTop", () => {
  const items = [{ id: "a", label: "A" }];
  it("sticks below the site header by default", () => {
    render(<SectionAnchorNav ariaLabel="nav" items={items} />);
    expect(screen.getByTestId("section-anchor-nav").style.top).toBe("var(--chrome-top, 82px)");
  });
  it("uses the top a caller passes", () => {
    render(<SectionAnchorNav ariaLabel="nav" items={items} stickyTop="calc(var(--chrome-top, 82px) + var(--admin-strip-h, 0px))" />);
    expect(screen.getByTestId("section-anchor-nav").style.top).toBe("calc(var(--chrome-top, 82px) + var(--admin-strip-h, 0px))");
  });
});
