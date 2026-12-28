import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("next-intl", () => ({ useTranslations: () => (key) => key }));

vi.mock("@/components/ShareButton", () => ({
  default: () => <div data-testid="share-overlay" />,
}));
vi.mock("@/components/ImageWithFallback", () => ({
  default: () => <div data-testid="image" />,
}));
vi.mock("@/components/Lightbox", () => ({
  default: () => null,
}));
vi.mock("@phosphor-icons/react", () => ({
  // MEH-3824: offer-switch icons (lib/chip-icons.js)
  Basket: () => null, ShoppingBagOpen: () => null,
  ShoppingBag: () => null, // MEH-4000: site_orders chip icon
  CalendarCheck: () => null, // MEH-4475: open_saturday chip icon
  UsersThree: () => null,
  CalendarBlank: () => null,
  CookingPot: () => null,
  SealCheck: (props) => <span data-testid="seal-icon" {...props} />,
  CaretLeft: (props) => <span data-testid="caret-icon" {...props} />,
  Images: (props) => <span data-testid="images-icon" {...props} />,
  // MEH-2584: BadgeRow now imports lib/chip-icons.js (badge glyphs).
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

import ImageGallery from "@/components/ImageGallery";

// MEH-3611: an imageless business's logo sits in the masthead, beside the h1.
describe("ImageGallery masthead logo (MEH-3611)", () => {
  // Sapir 28/12: every badge is in the row under the name (ProducerHeader).
  it("holds no badge", () => {
    const { container } = render(<ImageGallery images={[]} producerName="סבון עז נעמה" />);
    expect(container.querySelector("[data-badge]")).toBeNull();
  });

  it("no logo → no logo circle", () => {
    render(<ImageGallery images={[]} producerName="סבון עז נעמה" />);
    expect(screen.queryByTestId("business-logo")).toBeNull();
  });

  it("a logo → the circle in the name block", () => {
    render(<ImageGallery images={[]} producerName="סבון עז נעמה" logoUrl="https://cdn/logo.png" />);
    const block = screen.getByTestId("masthead-name-block");
    expect(block.querySelector('[data-testid="business-logo"] img').getAttribute("src")).toBe("https://cdn/logo.png");
  });
});

// Since 28/12/2026 (Sapir) the logo of a business with photos stands beside its
// name in the business card (ProducerDetail), at every width, never on the photo.
describe("ImageGallery cover (MEH-3611)", () => {
  it("photos + logo → no logo circle of the gallery's own", () => {
    render(<ImageGallery images={["https://res.cloudinary.com/demo/image/upload/a.jpg"]} producerName="מאפיית הגבעה" logoUrl="https://cdn/logo.png" />);
    expect(screen.queryByTestId("business-logo")).toBeNull();
  });
});
