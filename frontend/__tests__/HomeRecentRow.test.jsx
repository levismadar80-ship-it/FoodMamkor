// @ts-check
/**
 * MEH-3080 (Sapir 22/12, «מאשרת»): with only one or two recent views, a lone
 * card under a big «צפית לאחרונה» heading in the middle of the page looked
 * empty. Then a short row of links sits right under the search instead
 * (Booking's «continue your search» line), and the shelf after the businesses
 * stays for three or more. What decides it is the stored count, which the
 * pre-paint scripts can read before the first paint, so neither one moves the
 * page when it appears.
 *
 * States: 0 stored → neither; 1 or 2 → the row only; 3+ → the shelf only.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";

vi.mock("next-intl", () => ({ useTranslations: () => (k) => k }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ children, ...p }) => <a {...p}>{children}</a> }));
vi.mock("next/image", () => ({
  // eslint-disable-next-line @next/next/no-img-element
  default: ({ alt, src }) => <img alt={alt} src={src} />,
}));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null, loading: false }) }));
vi.mock("@/hooks/useScrollAffordance", () => ({
  default: () => ({ scrollRef: { current: null }, canScrollStart: false, canScrollEnd: false }),
  ScrollArrows: () => null,
}));

import { HomeRecentlyViewed, RECENT_PREPAINT_SCRIPT } from "@/app/[locale]/home/HomeStaticBlocks";
import { HomeRecentRow, RECENT_ROW_PREPAINT_SCRIPT } from "@/app/[locale]/home/HomeRecentRow";
import { STORAGE_KEY, TTL_MS, recentLayout } from "@/lib/recently-viewed";

const store = (n, age = 1000) =>
  localStorage.setItem(STORAGE_KEY, JSON.stringify(
    Array.from({ length: n }, (_, i) => ({ id: i + 1, viewedAt: Date.now() - age - i })),
  ));
const biz = (n) => Array.from({ length: n }, (_, i) => ({ id: i + 1, slug: `b${i + 1}`, name: `עסק ${i + 1}`, city: "חיפה" }));

/** Runs a pre-paint script against a hidden element; true when it stays hidden. */
function staysHidden(script) {
  document.body.innerHTML = "<div hidden></div>";
  const el = /** @type {HTMLElement} */ (document.body.firstElementChild);
  new Function("document", script)({ currentScript: { previousElementSibling: el } });
  return el.hidden;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-22T10:00:00Z") });
  localStorage.clear();
});
afterEach(() => vi.useRealTimers());

describe("recentLayout: the stored count decides row or shelf", () => {
  it.each([[0, "none"], [1, "row"], [2, "row"], [3, "shelf"], [5, "shelf"]])("%i → %s", (n, want) => {
    expect(recentLayout(n)).toBe(want);
  });
});

describe("pre-paint scripts agree with recentLayout", () => {
  it.each([[0, true, true], [1, false, true], [2, false, true], [3, true, false], [5, true, false]])(
    "%i stored → row hidden %s, shelf hidden %s",
    (n, rowHidden, shelfHidden) => {
      if (n) store(n);
      expect(staysHidden(RECENT_ROW_PREPAINT_SCRIPT)).toBe(rowHidden);
      expect(staysHidden(RECENT_PREPAINT_SCRIPT)).toBe(shelfHidden);
    },
  );

  it("an expired view does not count", () => {
    store(1, TTL_MS + 1000);
    expect(staysHidden(RECENT_ROW_PREPAINT_SCRIPT)).toBe(true);
  });

  it("the row script reads the same key and TTL", () => {
    expect(RECENT_ROW_PREPAINT_SCRIPT).toContain(JSON.stringify(STORAGE_KEY));
    expect(RECENT_ROW_PREPAINT_SCRIPT).toContain(String(TTL_MS));
  });
});

describe("HomeRecentRow", () => {
  it("server HTML: a hidden frame with its pre-paint script", () => {
    const html = renderToString(<HomeRecentRow items={[]} settled={false} />);
    expect(html).toContain('data-testid="home-recent-row"');
    expect(html).toMatch(/<nav[^>]*hidden/);
    expect(html).toContain("<script>");
  });

  it("one view: one link to the business, labelled by the existing heading", () => {
    store(1);
    render(<HomeRecentRow items={biz(1)} settled />);
    const row = screen.getByTestId("home-recent-row");
    expect(row.getAttribute("aria-label")).toBe("home.recent.heading");
    const links = screen.getAllByTestId("home-recent-row-link");
    expect(links).toHaveLength(1);
    expect(links[0].textContent).toContain("עסק 1");
  });

  it("two views: two links", () => {
    store(2);
    render(<HomeRecentRow items={biz(2)} settled />);
    expect(screen.getAllByTestId("home-recent-row-link")).toHaveLength(2);
  });

  it("three or more stored: no row (the shelf takes them)", () => {
    store(3);
    const { container } = render(<HomeRecentRow items={biz(3)} settled />);
    expect(container.querySelector("nav")).toBeNull();
  });

  it("nothing stored: nothing", () => {
    const { container } = render(<HomeRecentRow items={[]} settled />);
    expect(container.querySelector("nav")).toBeNull();
  });

  it("stored but still loading: the frame keeps its height", () => {
    store(1);
    render(<HomeRecentRow items={[]} settled={false} />);
    expect(screen.getByTestId("home-recent-row").getAttribute("aria-busy")).toBe("true");
  });
});

describe("HomeRecentlyViewed shelf leaves one or two views to the row", () => {
  it("two stored: no shelf, no placeholder", () => {
    store(2);
    const { container } = render(<HomeRecentlyViewed items={biz(2)} settled />);
    expect(container.querySelector("section")).toBeNull();
  });

  it("three stored: the shelf with three cards", () => {
    store(3);
    render(<HomeRecentlyViewed items={biz(3)} settled />);
    expect(screen.getAllByTestId("home-recent-card")).toHaveLength(3);
  });
});
