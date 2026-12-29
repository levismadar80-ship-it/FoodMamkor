// @ts-check
/**
 * MEH-3080 (11/12): «צפית לאחרונה» sits right under the hero, so it must not
 * push the page down when it arrives. Like the favorites strip (MEH-2743) it
 * is a hidden frame in the server HTML that an inline script shows before the
 * first paint when storage holds a recent view, and it keeps empty frames
 * until the businesses load.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";

vi.mock("next-intl", () => ({ useTranslations: () => (k) => k }));
vi.mock("@/i18n/navigation", () => ({
  // A business card prefetches on intent (useIntentPrefetch → useRouter).
  useRouter: () => ({ prefetch: () => {} }),
  Link: ({ children, prefetch: _p, ...p }) => <a {...p}>{children}</a>,
}));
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
import { STORAGE_KEY, TTL_MS, recentLayout } from "@/lib/recently-viewed";

const store = (entries) => localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));

beforeEach(() => localStorage.clear());

describe("HomeRecentlyViewed near the top (MEH-3080)", () => {
  it("server HTML: a hidden frame with the pre-paint script after it", () => {
    const html = renderToString(<HomeRecentlyViewed items={[]} settled={false} />);
    expect(html).toContain('data-testid="home-recent-placeholder"');
    expect(html).toMatch(/<section[^>]*hidden/);
    expect(html).toContain("<script>");
  });

  it("the script reads the same key and TTL as lib/recently-viewed.js", () => {
    expect(RECENT_PREPAINT_SCRIPT).toContain(JSON.stringify(STORAGE_KEY));
    expect(RECENT_PREPAINT_SCRIPT).toContain(String(TTL_MS));
  });

  it("the script shows the frame for a view inside the TTL, not for an old one", () => {
    const run = () => {
      document.body.innerHTML = "<section hidden></section>";
      const section = document.body.firstElementChild;
      // The script reads document.currentScript.previousElementSibling.
      const fn = new Function("document", RECENT_PREPAINT_SCRIPT);
      fn({ currentScript: { previousElementSibling: section } });
      return section.hidden;
    };
    // MEH-3080 (22/12): the shelf is for three or more; one or two show nothing.
    store([1, 2, 3].map((id) => ({ id, viewedAt: Date.now() - 1000 })));
    expect(run()).toBe(false);
    store([1, 2, 3].map((id) => ({ id, viewedAt: Date.now() - TTL_MS - 1000 })));
    expect(run()).toBe(true);
    localStorage.clear();
    expect(run()).toBe(true);
  });

  it("with a stored view, empty frames hold the place until the businesses load", () => {
    store([1, 2, 3].map((id) => ({ id, viewedAt: Date.now() })));
    render(<HomeRecentlyViewed items={[]} settled={false} />);
    expect(screen.getByTestId("home-recent-placeholder")).toBeTruthy();
  });

  it("nothing stored → nothing on screen after mount", () => {
    const { container } = render(<HomeRecentlyViewed items={[]} settled />);
    expect(container.querySelector("section")).toBeNull();
  });

  it("a long mixed Hebrew/Latin name wraps to two lines instead of a one-line cut (15/12)", () => {
    // Layout is not measured in jsdom, so this reads the rendered element's
    // classes: one-line `truncate` cut «בדיקת הזמנות AI 13/12» mid-run.
    store([7, 8, 9].map((id) => ({ id, viewedAt: Date.now() })));
    const name = "בדיקת הזמנות AI 13/12";
    const other = (id) => ({ id, slug: `s${id}`, name: `עסק ${id}`, city: "חיפה" });
    render(<HomeRecentlyViewed items={[{ id: 7, slug: "x", name, city: "חיפה" }, other(8), other(9)]} settled />);
    // <bdi> keeps the name in its own order; the line around it starts at the
    // page's side, so it carries the clamp (PR 8253).
    const text = screen.getByText(name);
    expect(text.tagName).toBe("BDI");
    const line = text.closest("[class]");
    expect(line.className).toContain("line-clamp-2");
    expect(line.className).not.toMatch(/\btruncate\b/);
    expect(line.getAttribute("dir")).toBeNull();
  });
});

// MEH-3080 (Sapir 22/12): with one or two recent views nothing shows, neither
// a lone card nor the small row under the search that was tried and removed.
describe("one or two recent views show nothing", () => {
  it.each([[0, "none"], [1, "none"], [2, "none"], [3, "shelf"], [5, "shelf"]])("recentLayout(%i) → %s", (n, want) => {
    expect(recentLayout(n)).toBe(want);
  });

  it("two stored: the pre-paint script keeps the frame hidden, and no shelf after mount", () => {
    store([1, 2].map((id) => ({ id, viewedAt: Date.now() })));
    const section = { hidden: true };
    new Function("document", RECENT_PREPAINT_SCRIPT)({ currentScript: { previousElementSibling: section } });
    expect(section.hidden).toBe(true);
    const both = [1, 2].map((id) => ({ id, slug: `s${id}`, name: `עסק ${id}`, city: "חיפה" }));
    render(<HomeRecentlyViewed items={both} settled />);
    expect(screen.queryByRole("region")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });
});
