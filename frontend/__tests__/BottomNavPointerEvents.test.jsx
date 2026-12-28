import { describe, it, expect, vi, beforeEach } from "vitest";
import { render } from "@testing-library/react";
import BottomNav from "@/components/BottomNav";

// MEH-1253: the full-width fixed BottomNav wrapper was a click-SHIELD — the
// transparent band (side gutters + the safe-area/16px paddingBottom below the
// pill) swallowed clicks/scroll on page content under it. Fix mirrors the
// Header shield (MEH-1251 Chunk B, PR #1805): pointer-events-none on the
// wrapper, pointer-events-auto on the <nav> pill so the pill (and everything
// interactive inside it) still works. These tests assert the class contract;
// live tap pass-through is a mobile QA item.

const userRef = { current: null };
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: userRef.current, logout: vi.fn() }),
}));

vi.mock("@/i18n/navigation", () => ({
  // MEH-2578: the chrome now takes Link from here, not next/link.
  Link: ({ children, href, ...props }) => (
    <a href={typeof href === "string" ? href : "#"} {...props}>
      {children}
    </a>
  ),
  usePathname: () => "/about",
  // MEH-3628: BottomNav prefetches a tab on touch through useRouter.
  useRouter: () => ({ prefetch: () => {}, push: () => {}, replace: () => {} }),
}));

vi.mock("next-intl", () => ({
  useTranslations: () => (key, vars) => {
    let out = key;
    if (vars) for (const [k, v] of Object.entries(vars)) out = out.replaceAll(`{${k}}`, String(v));
    return out;
  },
}));


vi.mock("framer-motion", () => ({
  useInView: () => true,
  // Strip animation-only props so they don't hit the DOM as attributes.
  motion: { div: ({ initial, animate, transition, ...props }) => <div {...props} /> },
  // MEH-4277: BottomNav's indicator is an `m.div` under LazyMotion.
  m: { div: ({ initial, animate, transition, ...props }) => <div {...props} /> },
  LazyMotion: ({ children }) => children,
}));

// MEH-2965: BottomNav reads the listing-supply gates; closed here, so the pill
// keeps «אודות» and this suite stays about its own subject.
vi.mock("@/lib/use-events-nav-gate", () => ({ useEventsNavGate: () => false, useEventsNavGateState: () => ({ visible: !!(false), settled: true }) }));
vi.mock("@/lib/use-experiences-nav-gate", () => ({ useExperiencesNavGate: () => false, useExperiencesNavGateState: () => ({ visible: !!(false), settled: true }) }));
vi.mock("@/lib/use-hub-nav-gate", () => ({ useHubNavGate: () => false, useHubNavGateState: () => ({ visible: !!(false), settled: true }) }));

vi.mock("@phosphor-icons/react", () => ({
  ShoppingBag: () => null, ShoppingCartSimple: () => null, // the cart button (MEH-4821)
  UsersThree: () => null, ShoppingBagOpen: () => null, Tag: () => null,
  House: (props) => <span data-testid="icon-house" {...props} />,
  MapTrifold: (props) => <span data-testid="icon-map" {...props} />,
  Flower: (props) => <span data-testid="icon-flower" {...props} />,
  CalendarBlank: (props) => <span data-testid="icon-calendar" {...props} />,
  Basket: (props) => <span data-testid="icon-basket" {...props} />,
  User: (props) => <span data-testid="icon-user" {...props} />,
}));

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("@/components/AccountSheet", () => ({ default: () => null }));

describe("BottomNav pointer-events shield (MEH-1253)", () => {
  beforeEach(() => {
    userRef.current = null;
  });

  it("sets pointer-events-none on the full-width fixed wrapper (the click shield)", () => {
    const { container } = render(<BottomNav />);
    const wrapper = container.querySelector("div.fixed");
    expect(wrapper).not.toBeNull();
    expect(wrapper.className).toMatch(/\bpointer-events-none\b/);
    // Guardrail: pointer-events only — the fixed / z tokens are untouched.
    expect(wrapper.className).toMatch(/\bfixed\b/);
    expect(wrapper.className).toMatch(/(^|\s)z-bottom-nav(\s|$)/);
  });

  it("re-enables events on the pill and the cart, and not on the gap between them", () => {
    const { container } = render(<BottomNav />);
    const nav = container.querySelector("nav");
    expect(nav).not.toBeNull();
    expect(nav.className).not.toMatch(/\bpointer-events-auto\b/);
    const parts = [...nav.children].filter((el) => !el.hidden);
    expect(parts).toHaveLength(2);
    for (const part of parts) expect(part).toHaveClass("pointer-events-auto");
  });

  it("keeps interactive tabs inside the pointer-events-auto <nav> subtree", () => {
    const { container } = render(<BottomNav />);
    const nav = container.querySelector("nav");
    // The two core route links + the account-toggle button live inside <nav>, so
    // nothing interactive is stranded in the pointer-events-none band.
    expect([...nav.querySelectorAll("a[href]")].map((a) => a.getAttribute("href"))).toEqual(["/", "/cart"]);
    expect(nav.querySelector('button[aria-haspopup="dialog"]')).not.toBeNull();
  });
});
