import { describe, it, expect, vi, beforeEach } from "vitest";
import { render } from "@testing-library/react";
import Header from "@/components/Header";

// MEH-1251 Chunk B: the sticky full-width header band was a click-SHIELD over
// the transparent area beside the floating pill — it swallowed clicks on page
// content under it at the top of the viewport (reported: the admin toolbar
// "פרטים חסרים" button was dead). Fix = pointer-events-none on the shield
// (<header> + inner shell), pointer-events-auto on the <nav> pill so the pill
// (and everything interactive inside it) still works. These tests assert the
// class contract; live click pass-through is a mobile/desktop QA item.
//
// Mocks mirror Header.test.jsx (Header pulls from many context providers).

const userRef = { current: null };
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: userRef.current, logout: vi.fn() }),
}));

const pathnameRef = { current: "/about" };
vi.mock("next/navigation", () => ({
  usePathname: () => "/about",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}));


vi.mock("next-intl", () => ({
  useLocale: () => "he",
  useTranslations: () => (key, vars) => {
    let out = key;
    if (vars) for (const [k, v] of Object.entries(vars)) out = out.replaceAll(`{${k}}`, String(v));
    return out;
  },
}));

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("next/image", () => ({
  // eslint-disable-next-line @next/next/no-img-element
  default: ({ src, alt, ...props }) => <img src={src} alt={alt} {...props} />,
}));

vi.mock("@phosphor-icons/react", () => ({
  House: (props) => <span {...props} />, MapTrifold: (props) => <span {...props} />, Tag: (props) => <span {...props} />, // lib/use-main-links.js
  ArrowLeft: (props) => <span {...props} />,
  ArrowRight: (props) => <span {...props} />,
  Check: (props) => <span {...props} />,
  HeartStraight: (props) => <span {...props} />,
  MagnifyingGlass: (props) => <span data-testid="icon-search" {...props} />,
  // Glyph of the LanguageToggle (a row of the desktop UserMenu since MEH-4315) — a
  // vi.mock() factory replaces the whole module, so an unlisted export throws.
  Globe: (props) => <span data-testid="icon-globe" {...props} />,
  // MEH-4315: the account-menu icons (components/account-menu-icons.js), imported by Header now.
  Basket: (props) => <span data-icon="Basket" {...props} />, ShoppingBagOpen: (props) => <span data-icon="Basket" {...props} />,
  ShoppingBag: (props) => <span data-icon="ShoppingBag" {...props} />, ShoppingCartSimple: (props) => <span data-icon="ShoppingCartSimple" {...props} />, // HeaderCartLink
  Sparkle: (props) => <span data-icon="Sparkle" {...props} />, // AssistantButton
  Gauge: (props) => <span data-icon="Gauge" {...props} />,
  Gear: (props) => <span data-icon="Gear" {...props} />,
  Heart: (props) => <span data-icon="Heart" {...props} />,
  Lock: (props) => <span data-icon="Lock" {...props} />,
  Receipt: (props) => <span data-icon="Receipt" {...props} />,
  SignIn: (props) => <span data-icon="SignIn" {...props} />,
  SignOut: (props) => <span data-icon="SignOut" {...props} />,
  Storefront: (props) => <span data-icon="Storefront" {...props} />,
}));

vi.mock("@/i18n/navigation", () => ({
  // MEH-2578: the chrome now takes Link from here, not next/link.
  Link: ({ children, href, ...props }) => (
    <a href={typeof href === "string" ? href : "#"} {...props}>
      {children}
    </a>
  ),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => pathnameRef.current,
}));

describe("Header pointer-events shield (MEH-1251 Chunk B)", () => {
  beforeEach(() => {
    userRef.current = null;
    pathnameRef.current = "/about";
  });

  it("sets pointer-events-none on the sticky <header> band (the click shield)", () => {
    const { container } = render(<Header />);
    const header = container.querySelector("header");
    expect(header).not.toBeNull();
    expect(header.className).toMatch(/\bpointer-events-none\b/);
    // Guardrail: pointer-events only — the z / sticky tokens are untouched.
    expect(header.className).toMatch(/\bsticky\b/);
    expect(header.className).toMatch(/(^|\s)z-header(\s|$)/);
  });

  // MEH-4059 (06/12): no transform on the header. MEH-4161 added
  // `transform-gpu` on a guess; in Sapir's 06/12 iPhone recording the whole
  // header then went unpainted for ~9 frames at a route commit while the
  // sticky chip row (no transform) and the fixed BottomNav stayed drawn.
  // Nothing inside the header is `fixed` either: a sheet or menu that must
  // cover the page is portalled out (the header is a stacking context).
  it("has no transform class on the header and no fixed element inside it (MEH-4059)", () => {
    userRef.current = { id: "u1", name: "Dana", role: "consumer" };
    const { container } = render(<Header />);
    const header = container.querySelector("header");
    expect(header.className).not.toMatch(/transform|translate|will-change|scale-|rotate-|perspective|filter|contain/);
    expect(header.style.transform).toBe("");
    expect(header.querySelectorAll('[class~="fixed"]').length).toBe(0);
  });

  // MEH-3200 (Sapir 12/12): the phone pill is gone and the bar spans the
  // header. MEH-3080 keeps one shell <div> ([data-chrome-track]) as the
  // header's only child: it carries the 16px gutter and the hairline, spans
  // the width, and stays pointer-events-none so only the <nav> takes taps.
  it("has one full-width shell around the <nav>, and the shell takes no taps (MEH-3200, MEH-3080)", () => {
    const { container } = render(<Header />);
    const header = container.querySelector("header");
    expect(header.children).toHaveLength(1);
    const shell = header.firstElementChild;
    expect(shell).toHaveAttribute("data-chrome-track");
    expect(shell.className).toMatch(/\bpointer-events-none\b/);
    expect(shell.children).toHaveLength(1);
    expect(shell.firstElementChild.tagName).toBe("NAV");
    expect(shell.firstElementChild.className).toMatch(/(^|\s)w-full(\s|$)/);
  });

  it("re-enables events on the <nav> pill with pointer-events-auto", () => {
    const { container } = render(<Header />);
    const nav = container.querySelector("nav");
    expect(nav).not.toBeNull();
    expect(nav.className).toMatch(/\bpointer-events-auto\b/);
    // Not accidentally also -none.
    expect(nav.className).not.toMatch(/\bpointer-events-none\b/);
  });

  it("keeps interactive content inside the pointer-events-auto <nav> subtree (UserMenu dropdown)", () => {
    userRef.current = { id: "u1", name: "אורית", role: "admin" };
    const { container } = render(<Header />);
    const nav = container.querySelector("nav");
    // The avatar button (and its dropdown) render inside <nav>, so the
    // pointer-events-auto region covers them — nothing interactive is stranded
    // in the pointer-events-none band.
    const avatar = nav.querySelector('[aria-haspopup="menu"]');
    expect(avatar).not.toBeNull();
  });
});
