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

// MEH-3080 (11/12, first screen): the grid takes two slots from the page —
// the one location control above the list, and the trust band after the
// first row of cards (four: one row on desktop, two rows of two on a phone).
describe("HomeProducersGrid slots (MEH-3080)", () => {
  const list = (n) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `עסק ${i}`, slug: `p${i}` }));
  const band = <div data-testid="band" />;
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

  it("puts the band after the 4th card and before the 5th, once, spanning the row", () => {
    const p = list(8);
    render(<HomeProducersGrid {...gridProps} producers={p} visibleProducers={p} afterFirstRow={band} />);
    expect(screen.getAllByTestId("band")).toHaveLength(1);
    const cards = screen.getAllByTestId("card");
    const b = screen.getByTestId("band");
    expect(cards[3].compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(b.compareDocumentPosition(cards[4]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(b.parentElement.className).toContain("col-span-2");
    expect(b.parentElement.className).toContain("lg:col-span-4");
  });

  it("with fewer than 4 cards the band still shows once, after the list", () => {
    const p = list(3);
    render(<HomeProducersGrid {...gridProps} producers={p} visibleProducers={p} afterFirstRow={band} />);
    expect(screen.getAllByTestId("band")).toHaveLength(1);
    const cards = screen.getAllByTestId("card");
    expect(cards[2].compareDocumentPosition(screen.getByTestId("band")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  // Review of PR #6408: the band sat after the skeleton, then jumped into the
  // grid when the cards came. It takes the same slot in the skeleton now.
  it("while the list loads, the band holds its slot in the skeleton: after the 4th card, spanning the row", () => {
    render(<HomeProducersGrid {...gridProps} producersLoading visibleProducers={[]} afterFirstRow={band} />);
    expect(screen.getAllByTestId("band")).toHaveLength(1);
    const b = screen.getByTestId("band");
    const skeleton = b.parentElement.parentElement;
    const cells = Array.from(skeleton.children).filter((el) => el.tagName === "DIV");
    expect(cells.indexOf(b.parentElement), "four skeleton cards before it").toBe(4);
    // Train 11: the skeleton is one first page (HOME_FIRST_PAGE, #6406).
    expect(cells.length - 5, "the rest of the first page after it").toBe(HOME_FIRST_PAGE - 4);
    expect(b.parentElement.className).toContain("col-span-2");
    expect(b.parentElement.className).toContain("lg:col-span-4");
    expect(skeleton.className).toContain("grid-cols-2");
  });
});
