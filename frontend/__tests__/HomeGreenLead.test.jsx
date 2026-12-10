import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

/**
 * MEH-2441 — home page, design-distinct pass (Sapir 27/10).
 *
 * 1. The featured business ("היכרות") is a full-bleed brand-green band: the
 *    place (city · category) leads, then the name, then the quote.
 *    The "מאחורי הקלעים" sub-heading and the long description are gone.
 * 2. "איך זה עובד" and the comparison teaser left home — the module no longer
 *    exports them (HomeClient can't mount what doesn't exist).
 * 3. Category grid: no 01–10 numerals; the two large tiles are ירקות and
 *    לחמים ואפייה.
 *
 * Featured cells (5-state rule): null → nothing · photo → <img> · no photo or failed photo
 * → tonal plate · no city/category → no place line.
 */
// MEH-4467: a category's shown name is the real he.json category_names.<slug>.
vi.mock("next-intl", async () => {
  const he = (await import("@/messages/he.json")).default;
  const name = (key) => (key.startsWith("category_names.") ? he.category_names[key.slice(15)] : undefined);
  return {
    useTranslations: (ns) => Object.assign((k, v) => {
      const key = ns ? `${ns}.${k}` : k;
      return name(key) ?? (v?.name ? `${key}:${v.name}` : key);
    }, { has: (k) => name(k) !== undefined }),
  };
});
vi.mock("next/link", () => ({
  default: ({ children, href, ...p }) => (
    <a href={href} {...p}>
      {children}
    </a>
  ),
}));
vi.mock("next/image", () => ({
  default: ({ alt, src, onError, className }) => (
    <img alt={alt} src={src} onError={onError} className={className} />
  ),
}));
vi.mock("framer-motion", () => ({
  useInView: () => true,
  motion: {
    div: ({ children, initial, whileInView, viewport, transition, variants, ...p }) => <div {...p}>{children}</div>,
  },
}));
vi.mock("@/components/FadeInSection", () => ({
  default: ({ children, className }) => <div className={className}>{children}</div>,
}));
vi.mock("@/components/BusinessCtaLink", () => ({ default: ({ children }) => <a href="#">{children}</a> }));
vi.mock("@/hooks/useScrollAffordance", () => ({
  default: () => ({ ref: { current: null } }),
  ScrollArrows: () => null,
}));

import * as Blocks from "@/app/[locale]/home/HomeStaticBlocks";
import { HomeCategoryGrid } from "@/app/[locale]/home/HomeCategoryGrid";
import { CATEGORY_CARDS } from "@/lib/home-categories";
import he from "@/messages/he.json";

const { HomeFeaturedProducer } = Blocks;

const FEATURED = {
  name: "מאפיית השדה",
  city: "בנימינה",
  category: "לחמים ואפייה",
  photo: "https://res.cloudinary.com/demo/image/upload/v1/bread.jpg",
  quote: "לחם מחמצת שנאפה כל בוקר",
  story: "סיפור ארוך על המאפייה שמתחיל לפני עשרים שנה",
  href: "/maafiyat-hasade",
};

const classes = (el) => el.className.split(/\s+/);

describe("MEH-2441 — featured business on the green band", () => {
  it("is a full-bleed brand-green section", () => {
    render(<HomeFeaturedProducer featured={FEATURED} />);
    const band = screen.getByTestId("home-featured");
    expect(band.tagName).toBe("SECTION");
    expect(classes(band)).toEqual(expect.arrayContaining(["bg-primary", "text-background"]));
  });

  it("leads with the place, above the name, in an AA-passing cream", () => {
    render(<HomeFeaturedProducer featured={FEATURED} />);
    const place = screen.getByTestId("home-featured-place");
    expect(place.textContent).toBe("בנימינה · לחמים ואפייה");
    // gold-on-dark on bg-primary is 4.04:1 — under AA for 13px text.
    expect(classes(place)).toContain("text-background/90");
    expect(classes(place)).not.toContain("text-gold-on-dark");
    const name = screen.getByText(FEATURED.name);
    expect(place.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("drops the sub-heading and the long description; keeps the quote and the meet link", () => {
    render(<HomeFeaturedProducer featured={FEATURED} />);
    expect(screen.queryByText("home.featured.heading")).not.toBeInTheDocument();
    expect(screen.queryByText(FEATURED.story)).not.toBeInTheDocument();
    expect(screen.getByText(FEATURED.quote)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: `home.featured.cta_meet:${FEATURED.name}` })).toHaveAttribute(
      "href",
      FEATURED.href,
    );
  });

  it("the business name is an h3 under the section h2, so heading navigation reaches it", () => {
    render(<HomeFeaturedProducer featured={FEATURED} />);
    expect(screen.getByRole("heading", { level: 2, name: "home.featured.eyebrow" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: FEATURED.name })).toBeInTheDocument();
  });

  it("no href → no meet link, the rest still renders", () => {
    render(<HomeFeaturedProducer featured={{ ...FEATURED, href: undefined }} />);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.getByText(FEATURED.quote)).toBeInTheDocument();
  });

  it("writeHref → the write link; none → only the meet link", () => {
    const writeName = `home.featured.cta_write:${FEATURED.name}`;
    const { unmount } = render(<HomeFeaturedProducer featured={{ ...FEATURED, writeHref: "https://wa.me/972500000000" }} />);
    expect(screen.getByRole("link", { name: writeName })).toHaveAttribute("href", "https://wa.me/972500000000");
    unmount();
    render(<HomeFeaturedProducer featured={FEATURED} />);
    // by text, not role: an <a> without href has no link role, so a role query
    // would pass even if the write CTA rendered empty-handed
    expect(screen.queryByText(writeName)).not.toBeInTheDocument();
  });

  it("attribution → its line in AA cream; none → no empty line", () => {
    const attribution = "דנה כהן · מאפיית השדה, בנימינה";
    const { unmount } = render(<HomeFeaturedProducer featured={{ ...FEATURED, attribution }} />);
    expect(classes(screen.getByText(attribution))).toContain("text-background/90");
    unmount();
    const { container } = render(<HomeFeaturedProducer featured={FEATURED} />);
    expect(container.querySelectorAll("p.text-sm:not([data-testid=home-featured-place])")).toHaveLength(0);
  });

  it("no photo → the tonal plate from the start", () => {
    render(<HomeFeaturedProducer featured={{ ...FEATURED, photo: null }} />);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.getByTestId("home-featured-plate")).toBeInTheDocument();
  });

  it("renders nothing without a featured business", () => {
    const { container } = render(<HomeFeaturedProducer featured={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("a failed photo falls back to the tonal plate, never a broken image", () => {
    render(<HomeFeaturedProducer featured={FEATURED} />);
    fireEvent.error(screen.getByRole("img", { name: FEATURED.name }));
    expect(screen.queryByRole("img", { name: FEATURED.name })).not.toBeInTheDocument();
    expect(screen.getByTestId("home-featured-plate")).toBeInTheDocument();
  });

  it("no city and no category → no place line", () => {
    render(<HomeFeaturedProducer featured={{ ...FEATURED, city: null, category: null }} />);
    expect(screen.queryByTestId("home-featured-place")).not.toBeInTheDocument();
    expect(screen.getByText(FEATURED.name)).toBeInTheDocument();
  });
});

describe("MEH-2441 — blocks that left home", () => {
  it("HomeStaticBlocks no longer exports how-it-works or the comparison teaser", () => {
    expect(Blocks.HomeHowItWorks).toBeUndefined();
    expect(Blocks.HomeComparisonTeaser).toBeUndefined();
  });
});

describe("MEH-2441 — category grid", () => {
  it("leads with ירקות and לחמים ואפייה as the two large tiles", () => {
    expect(CATEGORY_CARDS.slice(0, 2).map((c) => he.category_names[c.slug])).toEqual(["ירקות", "לחמים ואפייה"]);
    expect(CATEGORY_CARDS).toHaveLength(10);
  });

  it("captions carry the name only — no 01–10 numerals", () => {
    render(<HomeCategoryGrid categoryCards={CATEGORY_CARDS} />);
    const captions = screen.getAllByTestId("home-category-caption");
    expect(captions).toHaveLength(10);
    captions.forEach((c, i) => {
      expect(c.textContent).toBe(he.category_names[CATEGORY_CARDS[i].slug]);
    });
  });
});
