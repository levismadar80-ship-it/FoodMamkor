/**
 * MEH-3628 — the header and the footer load a page from the first touch too.
 *
 * IntentPrefetchNav.test.jsx covers the bottom nav and the hook. This file
 * covers the other two users of useIntentPrefetch, so deleting the spread on
 * a Header NavLink, the logo or the footer «/producers» link goes red.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

const { prefetch, pathnameRef, anchor } = vi.hoisted(() => ({
  prefetch: vi.fn(),
  pathnameRef: { current: "/about" },
  anchor: ({ children, href, prefetch: _p, ...props }) => (
    <a href={typeof href === "string" ? href : "#"} {...props}>{children}</a>
  ),
}));
vi.mock("@/i18n/navigation", () => ({
  Link: anchor,
  usePathname: () => pathnameRef.current,
  useRouter: () => ({ prefetch, push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => pathnameRef.current,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}));
vi.mock("next/link", () => ({ default: anchor }));
// eslint-disable-next-line @next/next/no-img-element
vi.mock("next/image", () => ({ default: ({ alt }) => <img alt={alt ?? ""} /> }));
vi.mock("next-intl", () => ({ useLocale: () => "he", useTranslations: () => (key) => key }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null, logout: vi.fn() }), useOptionalAuth: () => ({ user: null }) }));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn(), get: vi.fn(() => new Promise(() => {})) } }));
vi.mock("@/lib/errors", () => ({ detailToMessage: (e) => String(e) }));
vi.mock("@/components/ui/ButtonSpinner", () => ({ default: () => null }));
vi.mock("@phosphor-icons/react", async (importOriginal) => {
  const icon = () => null;
  return {
  ...(await importOriginal()),
    ArrowLeft: icon, Check: icon, HeartStraight: icon,
    MagnifyingGlass: icon, MapPin: icon, Faders: icon, SealCheck: icon, Globe: icon,
    InstagramLogo: icon, FacebookLogo: icon, TiktokLogo: icon, YoutubeLogo: icon, ArrowRight: icon, CaretDown: icon,
    // MEH-4315: the account-menu icons Header imports now.
    Basket: icon, ShoppingBagOpen: icon, ShoppingBag: icon, ShoppingCartSimple: icon, Gauge: icon, Gear: icon, Heart: icon, Lock: icon, MapTrifold: icon, Receipt: icon, SignIn: icon, SignOut: icon, Sparkle: icon, Storefront: icon,
  };
});

import Header from "@/components/Header";
import Footer from "@/components/Footer";

beforeEach(() => {
  prefetch.mockClear();
  pathnameRef.current = "/about";
});

describe("header — prefetch on intent (MEH-3628)", () => {
  it("renders without prefetching anything", () => {
    render(<Header />);
    expect(prefetch).not.toHaveBeenCalled();
  });

  it("a touch on the logo starts loading the home page", () => {
    const { container } = render(<Header />);
    const logo = container.querySelector('header a[href="/"]');
    expect(logo).not.toBeNull();
    fireEvent.touchStart(logo);
    expect(prefetch.mock.calls).toEqual([["/"]]);
  });

  it.each([
    ["the cart", "header-cart-link", "/cart"],
    ["\"כניסה\"", "header-login-link", "/login?redirect=%2Fabout"],
  ])("a touch on %s starts loading its page", (_name, id, href) => {
    render(<Header />);
    fireEvent.touchStart(screen.getByTestId(id));
    expect(prefetch.mock.calls).toEqual([[href]]);
  });

  it("on the cart page the cart is the current page, and is not loaded again", () => {
    pathnameRef.current = "/cart";
    render(<Header />);
    const cart = screen.getByTestId("header-cart-link");
    fireEvent.touchStart(cart);
    expect(cart).toHaveAttribute("aria-current", "page");
    expect(prefetch).not.toHaveBeenCalled();
  });

  it("a page link beside the logo loads its page on a touch, and not the page already open", () => {
    pathnameRef.current = "/map";
    render(<Header />);
    const [home, map] = screen.getByTestId("header-page-links").querySelectorAll("a");
    fireEvent.touchStart(map);
    expect(prefetch).not.toHaveBeenCalled();
    fireEvent.touchStart(home);
    expect(prefetch.mock.calls).toEqual([["/"]]);
  });
});

describe("footer — prefetch on intent (MEH-3059 · MEH-3628)", () => {
  it("a touch on «כל בתי העסק» starts loading /producers", () => {
    const { container } = render(<Footer />);
    const link = container.querySelector('footer a[href="/producers"]');
    expect(link).not.toBeNull();
    fireEvent.touchStart(link);
    expect(prefetch.mock.calls).toEqual([["/producers"]]);
  });
});
