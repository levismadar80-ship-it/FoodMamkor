import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import ProducerCard from "@/components/ProducerCard";

/**
 * Blurred preview while the card photo loads (Sapir 15/12, Wolt/Airbnb-style
 * placeholder). The photo box paints a tiny blurred copy of the same photo
 * (lib/cloudinary.js blurPreviewUrl) until next/image reports the photo
 * loaded, then drops it so a transparent photo never shows the blur through.
 */

vi.mock("next-intl", () => ({ useTranslations: () => (key) => key, useLocale: () => "he" }));

vi.mock("next/link", () => ({
  default: ({ children, href, ...p }) => <a href={href} {...p}>{children}</a>,
}));
// next/image is the REAL component: the assertion is on the attribute it writes.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn(), delete: vi.fn(), get: vi.fn() } }));
vi.mock("@/lib/toast", () => ({
  showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock("@/lib/post-login-action", () => ({ enqueueFavoriteOnLogin: vi.fn() }));
vi.mock("@/lib/user-location", () => ({ useUserLocation: () => ({ coords: null }) }));
vi.mock("@/lib/cloudinary", async (o) => ({
  ...(await o()),
  optimizeCloudinary: (u) => u || null,
}));
vi.mock("@/lib/favorites-cache", () => ({
  ensureFavoritesLoaded: () => Promise.resolve(new Set()),
  isFavorited: () => false,
  setFavoritedLocal: () => {},
  subscribeFavorites: () => () => {},
}));
// BadgeRow (a real child) imports the locale-aware Link, which pulls
// next-intl's navigation into the module graph — unresolvable under this vitest
// config. Mocking the wrapper keeps the import chain jsdom-safe, exactly as
// ProducerCard.test.jsx does.
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <a href={href} {...props}>{children}</a>,
}));
vi.mock("@phosphor-icons/react", () => ({
  // MEH-3824: offer-switch icons (lib/chip-icons.js)
  Basket: () => null,
  ShoppingBag: () => null, // MEH-4000: site_orders chip icon
  CalendarCheck: () => null, // MEH-4475: open_saturday chip icon
  UsersThree: () => null,
  CalendarBlank: () => null,
  CookingPot: () => null,
  Leaf: (p) => <span data-testid="leaf-icon" {...p} />,
  HeartStraight: ({ weight, ...p }) => <span data-testid="icon-heart" {...p} />,
  Star: (p) => <span data-testid="icon-star" {...p} />,
  Truck: (p) => <span data-testid="icon-truck" {...p} />,
  // MEH-2584: BadgeRow now imports lib/chip-icons.js (badge glyphs).
  SealCheck: () => null,
  Package: () => null,
  Storefront: () => null, // MEH-2598: chip-icons on_site
  Certificate: () => null,
  Carrot: () => null,
  GrainsSlash: () => null,
  Barn: () => null,
  Medal: () => null,
  HandHeart: () => null,
  DropSlash: () => null,
  Cube: () => null,
  Clock: () => null,
}));

const RAW = "https://res.cloudinary.com/dfzpscjks/image/upload/v1796816473/mehamakor/u/a/b.jpg";
const producer = (images) => ({
  id: "00000000-0000-4000-8000-000000000001",
  name: "מאפיית רוח השדה",
  city: "זכרון יעקב",
  categories: [],
  images,
});
const photo = () => screen.getByRole("img", { name: "מאפיית רוח השדה" });
const box = () => photo().parentElement;

describe("ProducerCard — blurred preview while the photo loads", () => {
  it("paints the tiny blurred copy of its own photo behind it", () => {
    render(<ProducerCard producer={producer([RAW])} />);
    expect(box().style.backgroundImage).toBe(
      'url("https://res.cloudinary.com/dfzpscjks/image/upload/f_auto,q_auto:low,c_fill,g_auto,ar_4:3,w_32,e_blur:400/v1796816473/mehamakor/u/a/b.jpg")'
    );
  });

  it("drops the preview once the photo has loaded", async () => {
    render(<ProducerCard producer={producer([RAW])} />);
    expect(box().style.backgroundImage).not.toBe("");
    // next/image calls onLoad after its own decode() promise, so wait for it.
    fireEvent.load(photo());
    await waitFor(() => expect(box().style.backgroundImage).toBe(""));
  });

  it("no preview for a photo that is not one of our uploads", () => {
    render(<ProducerCard producer={producer(["https://example.com/x.jpg"])} />);
    expect(box().style.backgroundImage).toBe("");
  });

  it("no preview on the no-photo name plate", () => {
    const { container } = render(<ProducerCard producer={producer([])} />);
    expect(container.querySelector("[data-blur-preview]")).toBeNull();
  });
});
