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
// MEH-4467: the cards carry a slug only; the shown name is the real
// he.json category_names.<slug>, every other key echoes itself.
vi.mock("next-intl", async () => {
  const he = (await import("@/messages/he.json")).default;
  const name = (k) => (k.startsWith("category_names.") ? he.category_names[k.slice(15)] : undefined);
  const t = (k, v) => name(k) ?? (v?.name ? `${k}:${v.name}` : k);
  return { useTranslations: () => Object.assign(t, { has: (k) => name(k) !== undefined }) };
});
vi.mock("framer-motion", () => ({ useInView: () => true }));
vi.mock("@/components/FadeInSection", () => ({ default: ({ children }) => <div>{children}</div> }));

const DB = [{ id: 1, name: "בשר", slug: "meat" }, { id: 2, name: "דגים", slug: "fish" }];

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
