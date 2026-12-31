import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";

// MEH-4467 (Sapir 28/12): one photo at every width. From md it is as wide as
// the screen, the name lies on it, and «כל התמונות (N)» opens the rest.
vi.mock("next-intl", () => ({
  useTranslations: () => (key, vars) => {
    const flat = {
      open_aria: `הגדילו תמונה ${vars?.current ?? ""}`.trim(),
      image_alt: `תמונה ${vars?.current ?? ""}`.trim(),
      prev_aria: "תמונה קודמת",
      next_aria: "תמונה הבאה",
      thumb_aria: `עבור לתמונה ${vars?.n ?? ""}`.trim(),
      view_all: `כל התמונות (${vars?.n ?? ""})`.trim(),
    };
    return flat[key] ?? key;
  },
}));

// MEH-1358: ImageGallery now imports LocaleLink (masthead seal popover link);
// mock the i18n wrapper directly (BadgeRow.test / BottomNav.test precedent).
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

import ImageGallery from "@/components/ImageGallery";

// MEH-1334 (decision 6): the hero corner overlay is now the mobile SHARE
// button — the heart moved to the header quiet-actions row.
vi.mock("@/components/ShareButton", () => ({
  default: (props) => (
    <div data-testid="share-overlay" data-variant={props.variant} data-url={props.url} />
  ),
}));

// MEH-1693: the hero corner is a PAIR now — the heart rejoined the share
// circle. Stubbed for the same reason ShareButton is: the real one pulls in
// auth + the favorites cache, and this suite asserts hero composition.
vi.mock("@/components/FavoriteButton", () => ({
  default: (props) => (
    <div data-testid="fav-overlay" data-variant={props.variant} />
  ),
}));

// Forward the props we assert on (priority for LCP, src for identity).
vi.mock("@/components/ImageWithFallback", () => ({
  default: (props) => (
    <div data-testid="image" data-priority={props.priority ? "1" : "0"} data-src={props.src} />
  ),
}));

vi.mock("@/components/Lightbox", () => ({
  default: () => <div data-testid="lightbox" />,
}));

vi.mock("@phosphor-icons/react", () => ({
  Play: () => null, // VideoChip
  ArrowSquareOut: () => null,
  // MEH-3824: offer-switch icons (lib/chip-icons.js)
  Basket: () => null, ShoppingBagOpen: () => null,
  ShoppingBag: () => null, // MEH-4000: site_orders chip icon
  CalendarCheck: () => null, // MEH-4475: open_saturday chip icon
  UsersThree: () => null,
  CalendarBlank: () => null,
  CookingPot: () => null,
  Images: (props) => <span data-testid="images-icon" {...props} />,
  // MEH-2584: BadgeRow now imports lib/chip-icons.js (badge glyphs).
  SealCheck: () => null,
  Truck: () => null,
  Package: () => null,
  Storefront: () => null, // MEH-2598: chip-icons on_site
  Certificate: () => null,
  Leaf: () => null,
  Carrot: () => null,
  GrainsSlash: () => null,
  Barn: () => null,
  Medal: () => null,
  HandHeart: () => null,
  DropSlash: () => null,
  Cube: () => null,
  Clock: () => null,
}));

const urls = (n) => Array.from({ length: n }, (_, i) => `https://res.cloudinary.com/x/img${i}.jpg`);

describe("ImageGallery imaged state — one photo at every width (MEH-4467)", () => {
  it("one photo: one cover and no pill", () => {
    render(<ImageGallery images={urls(1)} />);
    expect(screen.getAllByTestId("gallery-carousel")).toHaveLength(1);
    expect(screen.queryByTestId("gallery-all-pill")).toBeNull();
  });

  it.each([2, 5])("%i photos: one cover, and the pill with the number", (count) => {
    render(<ImageGallery images={urls(count)} />);
    expect(screen.getAllByTestId("gallery-carousel")).toHaveLength(1);
    expect(screen.getByTestId("gallery-all-pill")).toHaveTextContent(`כל התמונות (${count})`);
  });

  it("the cover alone is eager/priority for LCP", () => {
    render(<ImageGallery images={urls(4)} />);
    const priorities = screen.getAllByTestId("image").map((img) => img.dataset.priority);
    expect(priorities.filter((p) => p === "1")).toHaveLength(1);
    expect(priorities[0]).toBe("1");
  });

  it("renders exactly one share overlay, pinned top-end at every width (MEH-1334 · MEH-2671)", () => {
    render(<ImageGallery images={urls(4)} producerId="p-1" shareUrl="https://x/p-1" />);
    const shares = screen.getAllByTestId("share-overlay");
    expect(shares).toHaveLength(1);
    expect(shares[0]).toHaveAttribute("data-variant", "overlay");
    expect(shares[0]).toHaveAttribute("data-url", "https://x/p-1");
    // MEH-2671: actions cluster at the inline-END corner (top-left in RTL),
    // the Apple/Material bidi rule; the counter chip took the start corner.
    expect(shares[0].parentElement.className).toMatch(/\bend-3\b/);
    expect(shares[0].parentElement.className).not.toMatch(/\bstart-3\b/);
    expect(shares[0].parentElement.className).toMatch(/top-3/);
    expect(shares[0].parentElement.className).toMatch(/z-20/);
    expect(shares[0].parentElement.className).not.toMatch(/hidden/);
  });

  // MEH-1693: same regression guard, for the heart that rejoined the corner.
  it("renders exactly one hero heart, clustered with the share circle (MEH-1693)", () => {
    render(<ImageGallery images={urls(4)} producerId="p-1" shareUrl="https://x/p-1" />);
    const hearts = screen.getAllByTestId("fav-overlay");
    expect(hearts).toHaveLength(1);
    expect(hearts[0]).toHaveAttribute("data-variant", "gallery");
    expect(hearts[0].parentElement).toBe(
      screen.getByTestId("share-overlay").parentElement
    );
    expect(hearts[0].parentElement.className).not.toMatch(/hidden/);
    // MEH-2671: heart leads the cluster (inline-start-most), the desktop
    // row's order: שמירה · שיתוף · עדכונים.
    expect(hearts[0].parentElement.firstElementChild).toBe(hearts[0]);
  });
});

describe("ImageGallery imaged state — mobile carousel (MEH-1047 chunk 2)", () => {
  const thumbs = () => screen.getAllByTestId("gallery-thumb");

  it("2 photos: two small ones, the first marked; a tap shows the second", () => {
    render(<ImageGallery images={urls(2)} />);
    expect(thumbs()).toHaveLength(2);
    expect(thumbs()[0]).toHaveAttribute("aria-current", "true");
    fireEvent.click(thumbs()[1]);
    expect(thumbs()[1]).toHaveAttribute("aria-current", "true");
    expect(thumbs()[0]).not.toHaveAttribute("aria-current");
  });
  it("4 photos: all four, no «+N»", () => {
    render(<ImageGallery images={urls(4)} />);
    expect(thumbs()).toHaveLength(4);
    expect(screen.queryByText(/^\+/)).not.toBeInTheDocument();
  });
  it("12 photos: three and «+9», named for all of them", () => {
    render(<ImageGallery images={urls(12)} />);
    expect(thumbs()).toHaveLength(4);
    expect(thumbs()[3]).toHaveTextContent("+9");
    expect(thumbs()[3]).toHaveAccessibleName(/12/);
  });
  it("one photo: no small ones", () => {
    render(<ImageGallery images={urls(1)} />);
    expect(screen.queryByTestId("gallery-thumbs")).not.toBeInTheDocument();
  });

});

// MEH-2593: the phone hero is edge to edge and ~4:3. The -mx-4 on the shared
// wrapper cancels ProducerDetail's px-4 (the only mount point). From md the
// page gives the height (--cover-h, ProducerDetail).
describe("ImageGallery hero size — MEH-2593", () => {
  it("the carousel is ~4:3 on phones and as tall as the page says from md", () => {
    render(<ImageGallery images={urls(1)} producerId="p1" producerName="X" />);
    const carousel = screen.getByTestId("gallery-carousel");
    expect(carousel.className).toContain("h-[max(13rem,min(60vw,340px))]");
    expect(carousel.className).toContain("md:h-[var(--cover-h,20rem)]");
    expect(carousel.className).not.toContain("h-52");
  });

  it("the wrapper bleeds to the screen edge on phones only", () => {
    render(<ImageGallery images={urls(3)} producerId="p1" producerName="X" />);
    const wrapper = screen.getByTestId("gallery-carousel").parentElement;
    expect(wrapper.className).toContain("-mx-4");
    expect(wrapper.className).toContain("md:mx-0");
  });
});

// Sapir 22/12: the page's way back sits on the start corner of the photo or
// of the no-photo masthead, opposite the heart / share / bell (end corner).
describe("ImageGallery backButton — the start corner (Sapir 22/12)", () => {
  const back = <span data-testid="probe-back">back</span>;
  it.each([
    ["no photo (masthead)", 0],
    ["one photo", 1],
    ["many photos", 5],
  ])("%s: the back button is alone in the start corner", (_label, n) => {
    render(<ImageGallery images={urls(n)} backButton={back} />);
    const corner = screen.getByTestId("probe-back").closest('[data-testid="gallery-back-corner"]');
    expect(corner.className).toMatch(/\bstart-3\b/);
    expect(corner.className).not.toMatch(/\bend-3\b/);
    expect(corner.children).toHaveLength(1);
    expect(within(corner).queryByTestId("gallery-thumbs")).toBeNull();
  });

  it("a business with a video: the small photos stand above «סרטון»", () => {
    render(<ImageGallery images={urls(3)} video={{ provider: "youtube", id: "abcdefghijk", url: "https://youtu.be/abcdefghijk", plays_in_page: true }} />);
    expect(screen.getByTestId("gallery-thumbs").className).toContain("bottom-[6.75rem]");
  });

  // Four of them reached the photo's middle at that height: a tap there changed the photo instead of opening it.
  it.each([[2, 2, null], [3, 3, null], [4, 3, "+2"], [12, 3, "+10"]])("a video and %i photos: %i places, the last says %s", (n, places, more) => {
    render(<ImageGallery images={urls(n)} video={{ provider: "youtube", id: "abcdefghijk", url: "https://youtu.be/abcdefghijk", plays_in_page: true }} />);
    const small = screen.getAllByTestId("gallery-thumb");
    expect(small).toHaveLength(places);
    if (!more) return expect(small.at(-1).textContent).toBe("");
    expect(small.at(-1)).toHaveTextContent(more);
    fireEvent.click(small.at(-1));
    expect(small.at(-1)).toHaveAttribute("aria-current", "true");
  });


  it("no back button: no empty corner", () => {
    render(<ImageGallery images={urls(3)} />);
    expect(screen.queryByTestId("gallery-back-corner")).not.toBeInTheDocument();
  });
});
