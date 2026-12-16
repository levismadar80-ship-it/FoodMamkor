import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import ProducerCard from "@/components/ProducerCard";

/**
 * Blurred preview while the card photo loads (Sapir 15/12, Wolt/Airbnb-style
 * placeholder). The photo box shows a blurred 320px R2 copy of the same photo
 * (lib/cloudinary.js previewPhotoUrl) under the photo until next/image reports
 * the photo loaded or failed, then removes it.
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
const R2_PREVIEW = "https://img.mehamakor.co.il/4x3/w320/v1796816473/mehamakor/u/a/b.jpg";
const producer = (images) => ({
  id: "00000000-0000-4000-8000-000000000001",
  name: "מאפיית רוח השדה",
  city: "זכרון יעקב",
  categories: [],
  images,
});
const photo = () => screen.getByRole("img", { name: "מאפיית רוח השדה" });
const preview = (container) => container.querySelector("[data-blur-preview]");

describe("ProducerCard — blurred preview while the photo loads", () => {
  it("shows our 320px R2 copy of its own photo, blurred, under the photo", () => {
    const { container } = render(<ProducerCard producer={producer([RAW])} />);
    const el = preview(container);
    expect(el.getAttribute("src")).toBe(R2_PREVIEW);
    expect(el.className).toContain("blur-md");
    expect(el.getAttribute("aria-hidden")).toBe("true");
    // Under the photo: earlier in the same box, so the photo paints on top.
    expect(el.parentElement).toBe(photo().parentElement);
    expect(el.compareDocumentPosition(photo()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("is lazy like the photo, eager on a first-screen card", () => {
    const { container, unmount } = render(<ProducerCard producer={producer([RAW])} />);
    expect(preview(container).getAttribute("loading")).toBe("lazy");
    unmount();
    const eager = render(<ProducerCard producer={producer([RAW])} imagePriority="high" />);
    expect(preview(eager.container).getAttribute("loading")).toBe("eager");
  });

  it("is removed once the photo has loaded", async () => {
    const { container } = render(<ProducerCard producer={producer([RAW])} />);
    expect(preview(container)).not.toBeNull();
    // next/image calls onLoad after its own decode() promise, so wait for it.
    fireEvent.load(photo());
    await waitFor(() => expect(preview(container)).toBeNull());
  });

  it("is removed when the photo fails (the name plate shows instead)", async () => {
    const { container } = render(<ProducerCard producer={producer([RAW])} />);
    fireEvent.error(photo());
    await waitFor(() => expect(preview(container)).toBeNull());
  });

  it("none for a photo with no R2 copy: an outside URL or an already-sized one", () => {
    const outside = render(<ProducerCard producer={producer(["https://example.com/x.jpg"])} />);
    expect(preview(outside.container)).toBeNull();
    outside.unmount();
    const sized = render(
      <ProducerCard producer={producer(["https://res.cloudinary.com/dfzpscjks/image/upload/w_640/v1/a.jpg"])} />
    );
    expect(preview(sized.container)).toBeNull();
  });

  it("none on the no-photo name plate", () => {
    const { container } = render(<ProducerCard producer={producer([])} />);
    expect(preview(container)).toBeNull();
  });
});
