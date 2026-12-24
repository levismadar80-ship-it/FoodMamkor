import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, queryByAttribute } from "@testing-library/react";
import ProducerCard from "@/components/ProducerCard";

/**
 * Blurred preview while the card photo loads (Sapir 15/12, Wolt/Airbnb-style
 * placeholder). The photo box shows a blurred small copy of the same photo
 * (lib/cloudinary.js previewPhotoUrl, through the image optimizer at its
 * smallest sizes since MEH-4088) under the photo until next/image reports
 * the photo loaded or failed, then removes it.
 *
 * MEH-4088 (21/12) also holds two weight cuts here: the logo is downloaded only
 * on the no-photo tile that draws it, and the card links prefetch on touch,
 * not on sight.
 */

const intl = vi.hoisted(() => ({ locale: "he" }));
vi.mock("next-intl", () => ({ useTranslations: () => (key) => key, useLocale: () => intl.locale }));

// next/image is the REAL component: the assertion is on the attribute it writes.
const prefetch = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), prefetch, replace: vi.fn() }),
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
vi.mock("@/i18n/navigation", async () => {
  const { default: NextLink } = await import("next/link");
  return { Link: (props) => <NextLink prefetch={false} {...props} /> };
});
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
// One card per test (auto cleanup, or unmount below), so the body is that card.
// queryBy* throws if there were two previews.
const preview = () => queryByAttribute("data-blur-preview", document.body, () => true);

describe("ProducerCard — blurred preview while the photo loads", () => {
  it("shows a small optimized copy of our R2 copy of its own photo, blurred, under the photo", () => {
    render(<ProducerCard producer={producer([RAW])} />);
    const el = preview();
    // MEH-4088: through the optimizer, never the 320px file itself.
    const src = new URL(el.getAttribute("src"), "http://x");
    expect(src.pathname).toBe("/_next/image");
    expect(src.searchParams.get("url")).toBe(R2_PREVIEW);
    // sizes 32px: the browser takes the smallest candidate that covers 32 CSS
    // px (64px on a 1.75x phone). The srcset lists the small copies.
    expect(el.getAttribute("sizes")).toBe("32px");
    expect(el.getAttribute("srcset")).toMatch(/&w=64&/);
    expect(el.className).toContain("blur-md");
    expect(el.getAttribute("aria-hidden")).toBe("true");
    // Under the photo: earlier in the same box, so the photo paints on top
    // (the photo is a later sibling of the preview).
    expect(photo().matches("[data-blur-preview] ~ *")).toBe(true);
    expect(el.compareDocumentPosition(photo()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("is lazy like the photo, eager on a first-screen card", () => {
    const { unmount } = render(<ProducerCard producer={producer([RAW])} />);
    expect(preview().getAttribute("loading")).toBe("lazy");
    unmount();
    render(<ProducerCard producer={producer([RAW])} imagePriority="high" />);
    expect(preview().getAttribute("loading")).toBe("eager");
  });

  it("is removed once the photo has loaded", async () => {
    render(<ProducerCard producer={producer([RAW])} />);
    expect(preview()).not.toBeNull();
    // next/image calls onLoad after its own decode() promise, so wait for it.
    fireEvent.load(photo());
    await waitFor(() => expect(preview()).toBeNull());
  });

  it("is removed when the photo fails (the name plate shows instead)", async () => {
    render(<ProducerCard producer={producer([RAW])} />);
    fireEvent.error(photo());
    await waitFor(() => expect(preview()).toBeNull());
  });

  it("none for a photo with no R2 copy: an outside URL or an already-sized one", () => {
    const { unmount } = render(<ProducerCard producer={producer(["https://example.com/x.jpg"])} />);
    expect(preview()).toBeNull();
    unmount();
    render(<ProducerCard producer={producer(["https://res.cloudinary.com/dfzpscjks/image/upload/w_640/v1/a.jpg"])} />);
    expect(preview()).toBeNull();
  });

  it("none on the no-photo name plate", () => {
    render(<ProducerCard producer={producer([])} />);
    expect(preview()).toBeNull();
  });
});

describe("ProducerCard — no download the card does not show (MEH-4088)", () => {
  const LOGO = "https://img.mehamakor.co.il/o/w320/v1/logo.png";
  const Real = window.Image;
  afterEach(() => vi.restoreAllMocks());
  const probed = () => {
    const seen = [];
    vi.spyOn(window, "Image").mockImplementation(function Probe() {
      const img = new Real();
      Object.defineProperty(img, "src", { set: (v) => seen.push(v), get: () => "" });
      return img;
    });
    return seen;
  };

  it("does not download the logo when the card shows a photo", () => {
    const seen = probed();
    render(<ProducerCard producer={{ ...producer([RAW]), logo_url: LOGO }} />);
    expect(seen).not.toContain(LOGO);
    expect(screen.queryByTestId("card-logo")).toBeNull();
  });

  it("still downloads and draws the logo on the no-photo tile", () => {
    const seen = probed();
    render(<ProducerCard producer={{ ...producer([]), logo_url: LOGO }} />);
    expect(seen).toContain(LOGO);
    expect(screen.getByTestId("card-logo")).toBeTruthy();
  });

  it("card links do not prefetch on sight, and prefetch the page on touch", () => {
    prefetch.mockClear();
    render(<ProducerCard producer={producer([RAW])} />);
    const links = screen.getAllByRole("link").filter((a) => a.getAttribute("href")?.includes("/"));
    expect(links.length).toBeGreaterThanOrEqual(2);
    expect(prefetch).not.toHaveBeenCalled();
    fireEvent.touchStart(links[0]);
    expect(prefetch).toHaveBeenCalledTimes(1);
    expect(prefetch.mock.calls[0][0]).toBe(links[0].getAttribute("href"));
  });

  it("a mouse resting anywhere on the card, not only on its links, fetches the whole page", async () => {
    prefetch.mockClear();
    render(<ProducerCard producer={producer([RAW])} />);
    fireEvent.pointerEnter(screen.getByTestId("producer-card"), { pointerType: "mouse" });
    await vi.waitFor(() => expect(prefetch).toHaveBeenLastCalledWith(expect.any(String), { kind: "full" }));
  });

  it("on the English site the prefetched page is the /en page the link opens", () => {
    prefetch.mockClear();
    intl.locale = "en";
    try {
      render(<ProducerCard producer={producer([RAW])} />);
      const link = screen.getAllByRole("link").find((a) => a.getAttribute("href")?.includes("/"));
      fireEvent.focus(link);
      expect(prefetch.mock.calls[0][0]).toBe(`/en${link.getAttribute("href")}`);
    } finally {
      intl.locale = "he";
    }
  });
});
