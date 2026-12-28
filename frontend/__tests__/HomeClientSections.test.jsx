/**
 * HomeClient, mounted for real under the real he.json (children stubbed).
 *
 * ADR-046 (Sapir 12/12) took the trust band out of the businesses grid: the one
 * trust line, «בלי מתווך באמצע…», is in the hero now, right under the value
 * line (HomeHeroSearchZone.test.jsx pins it there), and the band with its
 * business count is gone. What this file pins at page level:
 *   1. no trust band and no count line anywhere on the page;
 *   2. the retired MEH-1692 lead («בתי עסק שכבר בדקנו בשבילך») renders zero
 *      times page-wide;
 *   3. the one location control sits after the hero and before the businesses
 *      (the full order is HomeSectionOrderAdr.test.js);
 *   4. the hero subtitle renders once (positive guard);
 *   5. MEH-4110: «מה קורה» gets the server's lists and sits after the grid.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import en from "../messages/en.json";

// ---- child components: mocked to null so the band is what is under test ----
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("@/components/LocationModal", () => ({ default: () => null }));
vi.mock("@/app/[locale]/home/HomeHolidayShelf", () => ({ default: () => null }));
vi.mock("@/components/FridayDeliveryStrip", () => ({ default: () => null }));
vi.mock("@/components/BackToTop", () => ({ default: () => null }));
vi.mock("@/components/HomepageMiniMapSkeleton", () => ({ default: () => null }));
// MEH-2859: the events-only preview became the four-type HomeWhatsOn strip.
// MEH-4110: a marker that prints the seed it was handed (see the last block).
vi.mock("@/components/HomeWhatsOn", () => ({
  default: ({ initialSeed }) => <div data-testid="whats-on-stub" data-seed={JSON.stringify(initialSeed)} />,
}));
vi.mock("@/app/[locale]/home/HomeStaticBlocks", () => ({
  HomeFeaturedProducer: () => null,
  HomeRecentlyViewed: () => null,
  HomeFavoritesStrip: () => null,
  HomeCTA: () => null,
}));
// MEH-2724: the favorites strip reads useAuth; this file renders HomeClient
// without an AuthProvider, so the hook is stubbed like useHomePage below.
vi.mock("@/lib/use-favorite-producers", () => ({ useFavoriteProducers: () => ({ items: [], reserve: false }) }));
vi.mock("@/lib/use-home-orders", () => ({ useHomeOrders: () => ({ active: [], again: [], reserve: false }) }));
vi.mock("@/app/[locale]/home/HomeCategoryGrid", () => ({ HomeCategoryGrid: () => null }));
vi.mock("@/app/[locale]/home/HomeProducersGrid", () => ({
  HomeProducersGrid: ({ locationControlProps = null, inSeason = null }) => (
    <div data-testid="grid-stub" data-season={JSON.stringify(inSeason)}>{locationControlProps && <div data-testid="home-location-control" />}</div>
  ),
}));
// MEH-1287 chunk B added a child to HomeClient. It is stubbed for the same
// reason as every sibling above and NOT because it is inconvenient: this suite
// mounts the real HomeClient to pin the trust band, and an unstubbed
// HomeSeasonalNow pulls the real ProducerCard into the module graph, whose
// next-intl navigation import does not resolve under vitest's ESM loader
// ("Cannot find module .../next/navigation"). The suite then fails to LOAD —
// zero tests run, and the red says nothing about the trust band.
vi.mock("@/app/[locale]/home/HomeSeasonalNow", () => ({ default: () => null, seasonRowOf: (rows) => rows ?? [] }));
// MEH-4447: «מתכונים מהעונה» is stubbed for the same reason: it imports the
// threshold from the HomeSeasonalNow module mocked above.
vi.mock("@/app/[locale]/home/HomeSeasonalRecipes", () => ({ default: () => null }));
vi.mock("@/lib/seo", () => ({ buildHomeJsonLd: () => ({}), serializeJsonLd: () => "{}" }));

// HomeHero is NOT mocked to null — it renders home.hero.subtitle, which the
// positive guard below needs to observe. Mocking it away would make the
// "renders exactly once, byte-identical" assertion vacuous.
vi.mock("@/app/[locale]/home/HomeHero", () => ({
  HomeHero: () => {
    const { useTranslations } = require("next-intl");
    const t = useTranslations();
    return <p>{t("home.hero.subtitle")}</p>;
  },
}));

const useHomePage = vi.fn();
vi.mock("@/lib/use-home-page", () => ({ useHomePage: () => useHomePage() }));

// MEH-1832: page.js became an async Server Component (the SSR shell); the
// trust band this file tests lives in the client body, which moved to
// home/HomeClient.jsx. Same subject, same assertions — only the mount point
// changed, because an async component cannot be rendered by RTL.
import HomePage from "@/app/[locale]/home/HomeClient";

const OLD_LEAD = "בתי עסק שכבר בדקנו בשבילך";
const CATEGORIES = 6;

/** Every field page.js destructures. Only the stats flags vary per case. */
function hookState(producersCount) {
  return {
    user: null,
    producers: [], regionFallback: false, categories: [], filters: {}, chips: [],
    visibleCount: 0, producersLoading: false, geoLoading: false,
    recentlyViewed: [], showNewUserHint: false,
    locationModalOpen: false, setLocationModalOpen: vi.fn(),
    fridayMode: false, step0Visible: false, userCity: null,
    visibleProducers: [], hasMore: false, categoryCards: [],
    statsProducersCount: producersCount,
    statsCategoriesCount: CATEGORIES,
    statsLoaded: true,
    // Mirrors use-home-page.js: STATS_DISPLAY_THRESHOLD 5.
    showStatsCounter: producersCount >= 5,
    featuredProducer: null,
    geoActive: false, cityActive: false, dayActive: false, geoEmptyNotice: false,
    handleNearMe: vi.fn(), handleSurprise: vi.fn(), handleDeliveryCta: vi.fn(),
    handleDaySelected: vi.fn(), handleCitySelected: vi.fn(), handleClearLocation: vi.fn(),
    navigateToChip: vi.fn(),
    handleClearCategory: vi.fn(), handleLoadMore: vi.fn(), handleAdvanceFromStep0: vi.fn(),
  };
}

function renderAt(producersCount) {
  useHomePage.mockReturnValue(hookState(producersCount));
  return render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <HomePage />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  useHomePage.mockReset();
});

describe("ADR-046 — the trust line left the businesses grid", () => {
  it("draws no trust band, no count line and no count placeholder, at any count", () => {
    for (const n of [0, 3, 24, 25, 30, 500]) {
      const { unmount } = renderAt(n);
      for (const id of ["home-trust-band", "trust-count", "trust-count-skeleton"]) {
        expect(screen.queryByTestId(id), `count=${n} ${id}`).toBeNull();
      }
      unmount();
    }
  });

  it("renders the retired MEH-1692 lead zero times page-wide", () => {
    for (const n of [3, 12, 30]) {
      const { unmount, container } = renderAt(n);
      expect(container.textContent, `count=${n}`).not.toContain(OLD_LEAD);
      unmount();
    }
  });

  it("puts the one location control after the hero and inside the discovery grid", () => {
    renderAt(30);
    const hero = screen.getByText(he.home.hero.subtitle);
    const control = screen.getByTestId("home-location-control");
    const grid = screen.getByTestId("grid-stub");
    expect(screen.getAllByTestId("home-location-control")).toHaveLength(1);
    expect(grid.contains(control)).toBe(true);
    expect(hero.compareDocumentPosition(control) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("MEH-1692 — positive guards (surfaces that must NOT change)", () => {
  it("home.hero.subtitle still renders exactly once, byte-identical", () => {
    const { unmount } = renderAt(30);
    const hits = screen.getAllByText(he.home.hero.subtitle);
    expect(hits).toHaveLength(1);
    unmount();
  });

  // MEH-3080 (first screen) reworded the subtitle on purpose: the old one
  // claimed «בתי עסק שכבר בדקנו בשבילכם», the overclaim MEH-1692 flagged. The
  // guard now pins that the claim does not come back, not the exact words.
  it("the hero subtitle does not bring back the «כבר בדקנו» claim", () => {
    expect(he.home.hero.subtitle).not.toContain("בדקנו");
    expect(he.home.hero.subtitle).not.toContain(OLD_LEAD);
  });

  it("nav.trust_strip is gone from he.json (MEH-4321: the claim is no longer true)", () => {
    // Config shape, not behaviour: the Header test below proves nothing renders it.
    expect(he.nav).not.toHaveProperty("trust_strip");
  });
});

describe("MEH-4110 — the «מה קורה» strip on the home page", () => {
  const SEED = { event: [{ id: 1 }], experience: [], groupBuy: null };
  function renderWith(props) {
    useHomePage.mockReturnValue(hookState(30));
    return render(
      <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
        <HomePage {...props} />
      </NextIntlClientProvider>,
    );
  }

  it("gets the lists the server read, unchanged", () => {
    renderWith({ initialWhatsOn: SEED });
    expect(JSON.parse(screen.getByTestId("whats-on-stub").dataset.seed)).toEqual(SEED);
  });

  it("no server lists: the strip gets null and reads for itself", () => {
    renderWith({});
    expect(screen.getByTestId("whats-on-stub").dataset.seed).toBe("null");
  });

  it("sits after the businesses grid (MEH-2859), once", () => {
    renderWith({});
    const grid = screen.getByTestId("grid-stub");
    const strip = screen.getByTestId("whats-on-stub");
    expect(grid.compareDocumentPosition(strip) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("ADR-046 — «עכשיו בעונה» in the businesses list", () => {
  it("hands the server's businesses in season to the list", () => {
    useHomePage.mockReturnValue(hookState(30));
    render(
      <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
        <HomePage initialInSeason={[{ id: "a" }, { id: "b" }, { id: "c" }]} />
      </NextIntlClientProvider>,
    );
    expect(JSON.parse(screen.getByTestId("grid-stub").dataset.season).map((p) => p.id)).toEqual(["a", "b", "c"]);
  });
});
