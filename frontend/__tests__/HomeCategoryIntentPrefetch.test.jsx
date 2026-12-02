import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { HomeCategoryGrid } from "@/app/[locale]/home/HomeCategoryGrid";
import { CATEGORY_CARDS, matchCategoryId } from "@/lib/home-categories";

// MEH-4088: the home category tiles load /producers on intent, not on sight.
// Five tiles in view each prefetched /producers' RSC into every home load
// (~30 KB, measured 02/12), which put home over the Lighthouse byte budget.

const prefetch = vi.fn();
vi.mock("@/i18n/navigation", () => ({
  // data-prefetch shows what the Link was asked to do on sight.
  Link: ({ children, href, prefetch: p, ...rest }) => (
    <a href={href} data-prefetch={String(p)} {...rest}>{children}</a>
  ),
  useRouter: () => ({ prefetch, push: () => {}, replace: () => {} }),
}));
vi.mock("next-intl", () => ({ useTranslations: () => Object.assign((k, v) => (v?.name ? `${k}:${v.name}` : k), { has: () => false }) }));
vi.mock("framer-motion", () => ({ useInView: () => true }));
vi.mock("@/components/FadeInSection", () => ({ default: ({ children }) => <div>{children}</div> }));

const DB = [{ id: 1, name: "בשר" }, { id: 2, name: "דגים" }];

describe("home category tiles prefetch on intent (MEH-4088)", () => {
  beforeEach(() => prefetch.mockClear());

  it("no tile prefetches on sight, and render asks for nothing", () => {
    render(<HomeCategoryGrid categoryCards={matchCategoryId(CATEGORY_CARDS, DB)} />);
    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(2);
    for (const a of links) expect(a).toHaveAttribute("data-prefetch", "false");
    expect(prefetch).not.toHaveBeenCalled();
  });

  it("a touch on a tile prefetches that tile's listing, once", () => {
    render(<HomeCategoryGrid categoryCards={matchCategoryId(CATEGORY_CARDS, DB)} />);
    const fish = screen.getAllByRole("link").find((a) => a.textContent.includes("דגים"));
    fireEvent.touchStart(fish);
    fireEvent.pointerEnter(fish);
    expect(prefetch).toHaveBeenCalledTimes(1);
    expect(prefetch).toHaveBeenCalledWith("/producers?category=2");
  });
});
