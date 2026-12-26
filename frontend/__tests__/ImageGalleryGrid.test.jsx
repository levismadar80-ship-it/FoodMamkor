import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";

// MEH-1047: the imaged state renders a desktop editorial grid (Direction B) —
// hero at inline-start + a tall stacked secondary column (≤2 cells), with the
// single "כל התמונות (N)" pill on the bottom stacked cell. Mobile keeps the
// swipeable carousel (chunk 2). This file covers the desktop grid densities.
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

describe("ImageGallery imaged state — desktop editorial grid (MEH-1047)", () => {
  it("1 image: no grid — keeps the full-width banner", () => {
    render(<ImageGallery images={urls(1)} />);
    expect(screen.queryByTestId("gallery-grid")).not.toBeInTheDocument();
  });

  it("2 images: hero + single companion, no stacked-pair rows, no pill", () => {
    render(<ImageGallery images={urls(2)} />);
    expect(screen.getByTestId("gallery-grid")).toBeInTheDocument();
    expect(screen.getByTestId("gallery-grid-hero")).toBeInTheDocument();
    expect(screen.getAllByTestId("gallery-grid-cell")).toHaveLength(1);
    expect(screen.queryByTestId("gallery-grid-pill-cell")).not.toBeInTheDocument();
    expect(screen.queryByTestId("gallery-all-pill")).not.toBeInTheDocument();
    // single companion → no 2-row template, hero does not span rows
    expect(screen.getByTestId("gallery-grid")).not.toHaveClass("grid-rows-2");
    expect(screen.getByTestId("gallery-grid-hero")).not.toHaveClass("row-span-2");
  });

  it("3 images: hero (row-span-2) + 2 stacked, pill shows total count", () => {
    render(<ImageGallery images={urls(3)} />);
    const grid = screen.getByTestId("gallery-grid");
    expect(grid).toHaveClass("grid-rows-2");
    expect(screen.getByTestId("gallery-grid-hero")).toHaveClass("row-span-2");
    expect(screen.getAllByTestId("gallery-grid-cell")).toHaveLength(1); // images[1]
    expect(screen.getByTestId("gallery-grid-pill-cell")).toBeInTheDocument(); // images[2]
    expect(screen.getByTestId("gallery-all-pill")).toHaveTextContent("כל התמונות (3)");
  });

  it("5 images (4+): only 2 secondary cells rendered, pill counts total (5)", () => {
    render(<ImageGallery images={urls(5)} />);
    // hero + exactly 2 secondary cells (one plain, one pill)
    expect(screen.getAllByTestId("gallery-grid-cell")).toHaveLength(1);
    expect(screen.getByTestId("gallery-grid-pill-cell")).toBeInTheDocument();
    expect(screen.getByTestId("gallery-all-pill")).toHaveTextContent("כל התמונות (5)");
  });

  it("grid hero image is eager/priority for LCP; secondary images are not", () => {
    render(<ImageGallery images={urls(4)} />);
    const heroImg = screen.getByTestId("gallery-grid-hero").querySelector('[data-testid="image"]');
    expect(heroImg).toHaveAttribute("data-priority", "1");
    // every non-hero grid image must not be priority
    const secondaryImgs = [
      ...screen.getByTestId("gallery-grid-cell").querySelectorAll('[data-testid="image"]'),
      ...screen.getByTestId("gallery-grid-pill-cell").querySelectorAll('[data-testid="image"]'),
    ];
    secondaryImgs.forEach((img) => expect(img).toHaveAttribute("data-priority", "0"));
  });

  it("renders exactly one mobile share overlay, pinned top-end (MEH-1334 · MEH-2671)", () => {
    // Regression guard: the overlay must not be trapped inside the md:hidden
    // carousel nor mounted twice. One instance, hoisted to the wrapper —
    // and mobile-only (lg:hidden): desktop share lives in the header
    // quiet-actions row, so the desktop hero stays clean (decision 6).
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
    expect(shares[0].parentElement.className).toMatch(/lg:hidden/);
  });

  // MEH-1693: same regression guard, for the heart that rejoined the corner.
  // The imaged branch has TWO hero mount points (desktop grid + mobile
  // carousel) under one wrapper, so "exactly one" is the thing that can break.
  it("renders exactly one hero heart, clustered with the share circle (MEH-1693)", () => {
    render(<ImageGallery images={urls(4)} producerId="p-1" shareUrl="https://x/p-1" />);
    const hearts = screen.getAllByTestId("fav-overlay");
    expect(hearts).toHaveLength(1);
    expect(hearts[0]).toHaveAttribute("data-variant", "gallery");
    expect(hearts[0].parentElement).toBe(
      screen.getByTestId("share-overlay").parentElement
    );
    expect(hearts[0].parentElement.className).toMatch(/lg:hidden/);
    // MEH-2671: heart leads the cluster (inline-start-most), the desktop
    // row's order: שמירה · שיתוף · עדכונים.
    expect(hearts[0].parentElement.firstElementChild).toBe(hearts[0]);
  });
});

describe("ImageGallery imaged state — mobile carousel (MEH-1047 chunk 2)", () => {
  it("shows a counter chip (current/total) and a gold progress bar, no dots", () => {
    render(<ImageGallery images={urls(5)} />);
    expect(screen.getByTestId("gallery-counter")).toHaveTextContent("1/5");
    // Bottom-end since 22/12: at the top it stood beside the way back, and
    // the arrow read as the gallery's «next».
    expect(screen.getByTestId("gallery-counter").className).toMatch(/\bend-4\b.*\bbottom-4\b/);
    expect(screen.getByTestId("gallery-counter").className).not.toMatch(/\btop-/);
    const progress = screen.getByTestId("gallery-progress");
    expect(progress).toBeInTheDocument();
    // gold fill child present
    expect(progress.querySelector(".bg-current.text-accent")).not.toBeNull();
    // dots + arrows removed — their aria-labels must no longer exist
    expect(screen.queryByLabelText(/עבור לתמונה/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText("תמונה קודמת")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("תמונה הבאה")).not.toBeInTheDocument();
  });

  it("omits counter + progress bar for a single image", () => {
    render(<ImageGallery images={urls(1)} />);
    expect(screen.queryByTestId("gallery-counter")).not.toBeInTheDocument();
    expect(screen.queryByTestId("gallery-progress")).not.toBeInTheDocument();
  });
});

// MEH-2593: the phone hero is edge to edge and ~4:3. The -mx-4 on the shared
// wrapper cancels ProducerDetail's px-4 (the only mount point); a single image
// on md+ stands 380px instead of the old 208px (h-52) strip.
describe("ImageGallery hero size — MEH-2593", () => {
  it("the carousel is ~4:3 on phones and 380px for a single image on md+", () => {
    render(<ImageGallery images={urls(1)} producerId="p1" producerName="X" />);
    const carousel = screen.getByTestId("gallery-carousel");
    expect(carousel.className).toContain("h-[min(78vw,340px)]");
    expect(carousel.className).toContain("md:h-[380px]");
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
    expect(within(corner).queryByTestId("gallery-counter")).toBeNull();
  });

  it("a business with a video: the counter stands above «סרטון», not on it", () => {
    render(<ImageGallery images={urls(3)} video={{ provider: "youtube", id: "abcdefghijk", url: "https://youtu.be/abcdefghijk", plays_in_page: true }} />);
    expect(screen.getByTestId("gallery-counter").className).toMatch(/\bbottom-16\b/);
  });

  it("no back button: no empty corner", () => {
    render(<ImageGallery images={urls(3)} />);
    expect(screen.queryByTestId("gallery-back-corner")).not.toBeInTheDocument();
  });
});
