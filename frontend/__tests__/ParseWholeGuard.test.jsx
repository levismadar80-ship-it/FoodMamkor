/**
 * 10/12/2026: a fixed bar is not drawn until its last child is parsed.
 * Chrome paints a half-parsed document when the parser yields; a fixed bar
 * painted that way grows (cookie banner 37 -> 129px) or reflows its tabs
 * (113 -> 66px) on the next frame, a layout shift. globals.css hides
 * `[data-parse-whole]` until it holds a `[data-parse-end]`, so the marker
 * must be the LAST element of the bar: anything after it could still be
 * unparsed when the bar shows. jsdom has no streaming parser or `:has()`
 * cascade, so this holds the shape the CSS relies on.
 * DISCRIMINATION: shown red with a marker moved above the last tab / the
 * banner's content, and with a marker removed.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import BottomNav from "@/components/BottomNav";
import CookieBanner from "@/components/CookieBanner";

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
  useTranslations: () => {
    const t = (key) => key;
    t.rich = (key) => key;
    return t;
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
  House: (props) => <span data-testid="icon-compass" {...props} />,
  MapTrifold: (props) => <span data-testid="icon-map" {...props} />,
  Tag: (props) => <span data-testid="icon-opportunities" {...props} />,
  Flower: (props) => <span data-testid="icon-flower" {...props} />,
  CalendarBlank: (props) => <span data-testid="icon-calendar" {...props} />,
  Basket: (props) => <span data-testid="icon-basket" {...props} />, ShoppingBagOpen: (props) => <span data-testid="icon-basket" {...props} />,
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

globalThis.ResizeObserver ??= class { observe() {} disconnect() {} };

afterEach(() => {
  cleanup();
  localStorage.clear();
});

// The last element of `root` in document order (deepest last descendant).
function lastElement(root) {
  const all = root.querySelectorAll("*");
  return all[all.length - 1];
}

function expectWholeBar(container) {
  const bars = container.querySelectorAll("[data-parse-whole]");
  expect(bars).toHaveLength(1);
  const bar = bars[0];
  const markers = bar.querySelectorAll("[data-parse-end]");
  expect(markers).toHaveLength(1);
  expect(lastElement(bar)).toBe(markers[0]);
  expect(markers[0].hidden).toBe(true);
  return bar;
}

describe("fixed bars are drawn only once fully parsed", () => {
  it("bottom nav: the marker comes after every tab", () => {
    const { container } = render(<BottomNav />);
    const bar = expectWholeBar(container);
    expect(bar.className).toMatch(/\bfixed\b/);
    expect(bar.querySelector("nav")).not.toBeNull();
  });

  it("cookie banner: the marker comes after both answers", () => {
    const { container } = render(<CookieBanner />);
    const bar = expectWholeBar(container);
    expect(bar.getAttribute("data-testid")).toBe("cookie-banner");
    const marker = bar.querySelector("[data-parse-end]");
    for (const id of ["cookie-accept-all", "cookie-essential-only"]) {
      const btn = bar.querySelector(`[data-testid="${id}"]`);
      expect(btn.compareDocumentPosition(marker) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  // Reads the stylesheet as text: no runner here applies the CSS cascade.
  it("globals.css hides a bar until its marker exists", () => {
    const css = fs.readFileSync(path.resolve(__dirname, "../app/globals.css"), "utf8");
    expect(css).toMatch(/\[data-parse-whole\]:not\(:has\(\[data-parse-end\]\)\)\s*\{\s*display: none !important;\s*\}/);
  });
});
