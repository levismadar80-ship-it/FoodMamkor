import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

// MEH-1247: closing the lightbox must return focus to the element that OPENED
// it (WAI-ARIA dialog "return focus to invoker"). Before the fix, focus was
// always restored to the md:hidden mobile banner button (`imageButtonRef`), so
// on the desktop editorial grid — where a hero/secondary CELL is the invoker —
// focus landed on a display:none element and the E2E focus assertion flaked.
vi.mock("next-intl", () => ({
  useTranslations: () => (key, vars) => {
    const flat = {
      open_aria: `הגדילו תמונה ${vars?.current ?? ""}`.trim(),
      image_alt: `תמונה ${vars?.current ?? ""}`.trim(),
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

vi.mock("@/components/FavoriteButton", () => ({
  default: () => <div data-testid="favorite-btn" />,
}));

vi.mock("@/components/ImageWithFallback", () => ({
  default: (props) => <div data-testid="image" data-src={props.src} />,
}));

// Expose the real onClose so the test can trigger a close from the lightbox.
vi.mock("@/components/Lightbox", () => ({
  default: ({ onClose }) => (
    <button type="button" data-testid="lightbox-close" onClick={onClose}>
      close
    </button>
  ),
}));

vi.mock("@phosphor-icons/react", async (importOriginal) => ({
  ...(await importOriginal()),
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

describe("ImageGallery — focus returns to the invoker on close (MEH-1247)", () => {
  it("«כל התמונות»: closing returns focus to the pill, not to the photo", async () => {
    render(<ImageGallery images={urls(3)} />);
    const pill = screen.getByTestId("gallery-all-pill");

    fireEvent.click(pill);
    fireEvent.click(await screen.findByTestId("lightbox-close"));

    expect(pill).toHaveFocus();
  });

  it("single image: closing returns focus to the full-width banner button", async () => {
    render(<ImageGallery images={urls(1)} />);
    const banner = screen.getByLabelText("הגדילו תמונה 1");

    fireEvent.click(banner);
    fireEvent.click(await screen.findByTestId("lightbox-close"));

    expect(banner).toHaveFocus();
  });
});
