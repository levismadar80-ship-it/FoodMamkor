import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { HomeHero } from "@/app/[locale]/home/HomeHero";
import { HomeProducersGrid } from "@/app/[locale]/home/HomeProducersGrid";
import { HOME_FIRST_PAGE } from "@/lib/home-feed-budget";

// MEH-1812: HomeHero now mounts EnSearchNotice, which calls useLocale() and
// pulls in LanguageToggle -> @/i18n/navigation. This spec covers HomeHero's own
// behaviour, so the notice is stubbed out rather than dragging the i18n
// navigation stack into it. Its own contract is asserted in
// __tests__/EnSearchNotice.test.jsx, including the /he absence case.
vi.mock("@/components/EnSearchNotice", () => ({ default: () => null }));


vi.mock("next-intl", () => ({
  useTranslations: () => (k, v) => (v ? `${k}:${JSON.stringify(v)}` : k),
}));
vi.mock("next/link", () => ({
  default: ({ children, href, ...p }) => <a href={href} {...p}>{children}</a>,
}));
vi.mock("framer-motion", () => {
  const strip = ({ children, initial, animate, whileInView, viewport, transition, ...p }, Tag) => (
    <Tag {...p}>{children}</Tag>
  );
  return {
    MotionConfig: ({ children }) => <>{children}</>,
    useInView: () => true,
    motion: {
      div: (props) => strip(props, "div"),
      h1: (props) => strip(props, "h1"),
      p: (props) => strip(props, "p"),
    },
  };
});
vi.mock("@/components/HeroSearch", () => ({ default: () => <div data-testid="hero-search" /> }));
vi.mock("@/lib/cloudinary", () => ({ optimizeCloudinary: () => "https://img/hero.jpg" }));
vi.mock("@/components/ProducerCard", () => ({ default: ({ producer }) => <div data-testid="card">{producer.name}</div> }));
vi.mock("@/components/ChipScrollRow", () => ({ default: () => null }));
// MEH-1774: this suite pulls use-home-page transitively (HomeProducersGrid
// imports LOAD_MORE_CAP from it), and that module now imports the locale-aware
// router. Stub it so next-intl's ESM createNavigation never loads under vitest.
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children, prefetch, ...p }) => <a href={typeof href === "string" ? href : href?.pathname} {...p}>{children}</a>,  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/" }));

const heroProps = {
  fridayMode: false,
  geoLoading: false,
  onNearMe: vi.fn(),
  onScrollDown: vi.fn(),
};

const gridProps = {
  producers: [],
  producersLoading: false,
  visibleProducers: [],
  hasMore: false,
  visibleCount: 8,
  filters: { category: [], delivery_city: "", has_delivery: false },
  chips: {},
  categories: [],
  showNewUserHint: false,
  fridayMode: false,
  onChipNavigate: () => {},
  onClearCategory: () => {},
  onClearLocation: () => {},
  onLoadMore: () => {},
  onSurprise: vi.fn(),
  hasProducers: true,
  geoActive: false,
  cityActive: false,
  geoEmptyNotice: false,
};

describe("HomeHero (MEH-1476 — surprise-me removed)", () => {
  // MEH-1690: "how it works" left the hero zone entirely (it lives only in the
  // HomeStaticBlocks section it used to scroll to), so this no longer asserts
  // its presence. MEH-3080 (first screen) moved near-me out of the hero too,
  // into the one location control above the list (HomeLocationControl.test).
  it("no longer renders the surprise-me button, near-me or how-it-works", () => {
    render(<HomeHero {...heroProps} />);
    expect(screen.queryByText("home.hero.surprise_me")).not.toBeInTheDocument();
    expect(screen.queryByText("home.hero.near_me")).not.toBeInTheDocument();
    expect(screen.queryByText("home.hero.how_it_works")).not.toBeInTheDocument();
  });
});

describe("Home producers footer", () => {
  it("only offers the next batch, with the compact button and the actual remaining count", () => {
    const onLoadMore = vi.fn();
    const items = [{ id: "p1", name: "מאפייה" }];
    render(<HomeProducersGrid {...gridProps} onLoadMore={onLoadMore} producers={items}
      visibleCount={8} visibleProducers={items} producersTotal={13} hasMore />);
    const footer = screen.getByTestId("home-results-more");
    const button = screen.getByRole("button", { name: 'home.producers.load_more:{"count":5}' });
    expect(footer).toContainElement(button);
    expect(button).toHaveAttribute("data-show-more", "compact");
    expect(screen.queryByText("home.hero.surprise_me")).not.toBeInTheDocument();
    expect(screen.queryByTestId("recommend-link-home")).not.toBeInTheDocument();
    fireEvent.click(button);
    expect(onLoadMore).toHaveBeenCalledOnce();
  });
});

// The one location control above the list (MEH-3080), and «עכשיו בעונה» as one
// row after the first eight businesses (ADR-046, Sapir 28/12/2026).
describe("HomeProducersGrid slots (MEH-3080)", () => {
  const list = (n) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `עסק ${i}`, slug: `p${i}` }));
  const control = <div data-testid="control" />;

  it("puts location before the filter button in the same row", () => {
    render(<HomeProducersGrid {...gridProps} locationControl={control} />);
    const filters = screen.getByTestId("home-filter-row");
    const location = screen.getByTestId("control");
    const button = screen.getByTestId("home-filters-button");
    expect(filters).toContainElement(location);
    expect(filters).toContainElement(button);
    expect(location.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  const season = (n) => list(n).map((p) => ({ ...p, id: `s${p.id}` }));
  const row = () => screen.getByTestId("home-seasonal-now");
  const follows = (a, b) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  /** The list's own cards, without the row's. */
  const cards = () => screen.getAllByTestId("card").filter((el) => !row().contains(el));

  it.each([8, 12])("the whole list, %i businesses: the row stands once after the 8th, across the grid", (n) => {
    const p = list(n);
    render(<HomeProducersGrid {...gridProps} producers={p} visibleProducers={p} inSeason={season(3)} />);
    expect(screen.getAllByTestId("home-seasonal-now")).toHaveLength(1);
    expect(cards()).toHaveLength(n);
    expect(follows(cards()[7], row())).toBe(true);
    expect(cards().slice(8).every((card) => follows(row(), card))).toBe(true);
    expect(screen.getByTestId("home-producers-grid")).toContainElement(row());
    expect(screen.getByTestId("home-season-slot")).toHaveClass("col-span-full");
  });

  // 30/12/2026: with no heading, the cards after the row read as «in season» too.
  it.each([9, 12])("%i businesses: the list goes on after the row under a heading of its own", (n) => {
    const p = list(n);
    render(<HomeProducersGrid {...gridProps} producers={p} visibleProducers={p} inSeason={season(3)} />);
    const heading = screen.getByTestId("home-more-heading");
    expect(follows(row(), heading)).toBe(true);
    expect(follows(heading, cards()[8])).toBe(true);
  });

  it("8 businesses: nothing after the row, so no heading", () => {
    const p = list(8);
    render(<HomeProducersGrid {...gridProps} producers={p} visibleProducers={p} inSeason={season(3)} />);
    expect(row()).toBeInTheDocument();
    expect(screen.queryByTestId("home-more-heading")).not.toBeInTheDocument();
  });

  it.each([0, 2])("%i businesses in season: no row and no empty slot in the list", (n) => {
    const p = list(12);
    render(<HomeProducersGrid {...gridProps} producers={p} visibleProducers={p} inSeason={season(n)} />);
    expect(screen.queryByTestId("home-seasonal-now")).toBeNull();
    expect(screen.queryByTestId("home-season-slot")).toBeNull();
  });

  it("fewer than 8 businesses: the row follows the list", () => {
    const p = list(7);
    render(<HomeProducersGrid {...gridProps} producers={p} visibleProducers={p} inSeason={season(3)} />);
    expect(screen.getAllByTestId("home-seasonal-now")).toHaveLength(1);
    expect(screen.getByTestId("home-producers-grid")).not.toContainElement(row());
    expect(follows(cards()[6], row())).toBe(true);
  });

  it("a filtered list is not cut in the middle: the row follows it, and only once its results are in", () => {
    const p = list(12);
    const props = { ...gridProps, producers: p, visibleProducers: p, inSeason: season(3) };
    const { rerender } = render(<HomeProducersGrid {...props} />);
    const inList = () => screen.getByTestId("home-producers-grid").contains(row());
    // The old results stay on screen while the new ones load, so the row stays too.
    rerender(<HomeProducersGrid {...props} cityActive="חיפה" producersLoading />);
    expect(inList()).toBe(true);
    rerender(<HomeProducersGrid {...props} cityActive="חיפה" />);
    expect(inList()).toBe(false);
    expect(follows(cards()[11], row())).toBe(true);
    rerender(<HomeProducersGrid {...props} />);
    expect(inList()).toBe(true);
  });

  // Review of PR #6408: a block that sat after the skeleton jumped into the
  // grid when the cards came. It takes the same slot in the skeleton.
  it("while the list loads, the row holds its slot in the skeleton: after the 8th card", () => {
    render(<HomeProducersGrid {...gridProps} producersLoading visibleProducers={[]} inSeason={season(3)} />);
    expect(screen.getAllByTestId("home-seasonal-now")).toHaveLength(1);
    const slot = row().parentElement;
    const cells = Array.from(slot.parentElement.children).filter((el) => el.tagName === "DIV");
    expect(cells.indexOf(slot), "eight skeleton cards before it").toBe(8);
    // Train 11: the skeleton is one first page (HOME_FIRST_PAGE, #6406).
    expect(cells.length - 9, "the rest of the first page after it").toBe(HOME_FIRST_PAGE - 8);
    expect(slot).toHaveClass("col-span-full");
    expect(slot.parentElement).toHaveClass("grid-cols-2");
  });

});
