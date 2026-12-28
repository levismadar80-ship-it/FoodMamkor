import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Activity, useLayoutEffect } from "react";
import { render, act } from "@testing-library/react";
import BottomNav from "@/components/BottomNav";
import SectionAnchorNav from "@/components/SectionAnchorNav";
import { HomeHero } from "@/app/[locale]/home/HomeHero";

// A tap on a business card replaces the whole page in one commit. A change to
// <html>'s inline style restyles every element, so one that lands after that
// commit makes the visitor wait for the same work again (measured 23/12: three
// full restyles, 685 ms at 6x CPU slowdown; one, 540 ms). These cases read
// <html> from a layout effect: that is where Next measures the new page, so
// what it sees there is what the first restyle pays for.

const pathname = vi.hoisted(() => ({ current: "/" }));
vi.mock("next-intl", () => ({ useTranslations: () => (key) => key, useLocale: () => "he" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {} }),
  usePathname: () => pathname.current,
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => <span data-href={String(href)} {...props}>{children}</span>,
  usePathname: () => pathname.current,
  useRouter: () => ({ prefetch: () => {}, push: () => {}, replace: () => {} }),
}));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null, logout: () => {} }) }));
vi.mock("@/lib/api", () => ({ default: { get: () => new Promise(() => {}) } }));
vi.mock("@/components/EnSearchNotice", () => ({ default: () => null }));
vi.mock("@/components/DiscoverySearchBar", () => ({ default: () => null }));

const root = document.documentElement;
const read = (name) => root.style.getPropertyValue(name);

/** What the browser does before a paint: every live observer reports. */
const beforePaint = () => act(() => {
  for (const observer of observers) if (observer.live) observer.callback([], observer);
});

/** @param {{ name: string, onCommit: (value: string) => void }} props */
function AtCommit({ name, onCommit }) {
  useLayoutEffect(() => { onCommit(read(name)); });
  return null;
}

/** @param {string[]} seen */
const bottomNavTree = (seen) => (
  <>
    <BottomNav />
    <AtCommit name="--bottom-nav-clearance" onCommit={(value) => seen.push(value)} />
  </>
);

let observers;
beforeEach(() => {
  pathname.current = "/";
  root.removeAttribute("style");
  observers = [];
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback) { this.callback = callback; observers.push(this); }
    observe() { this.live = true; }
    unobserve() {}
    disconnect() { this.live = false; }
  });
  vi.stubGlobal("IntersectionObserver", class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(
    /** @type {DOMRect} */ ({ height: 56, width: 390, top: 0, bottom: 56, left: 0, right: 390, x: 0, y: 0 }),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  root.removeAttribute("style");
});

describe("moving from a list to a business page restyles once", () => {
  it("the bottom bar's height goes in the same commit as the bar", () => {
    const seen = [];
    const tree = () => bottomNavTree(seen);
    const { rerender } = render(tree());
    expect(read("--bottom-nav-clearance")).toBe("56px");
    seen.length = 0;
    pathname.current = "/producer/123";
    rerender(tree());
    expect(seen[0]).toBe("");
    expect(read("--bottom-nav-clearance")).toBe("");
  });

  it("the bar's height stays while the bar stays", () => {
    const seen = [];
    const tree = () => bottomNavTree(seen);
    const { rerender } = render(tree());
    seen.length = 0;
    pathname.current = "/about";
    rerender(tree());
    expect(seen[0]).toBe("56px");
    expect(read("--bottom-nav-clearance")).toBe("56px");
  });

  // Next keeps the page she left, hidden (<Activity>), so the photo is still in
  // the document: only the observer's own state says it must not report again.
  it("the home photo's dock point goes in the same commit as the photo, stays gone, and is back with the page", () => {
    const seen = [];
    const tree = (home) => (
      <>
        <Activity mode={home ? "visible" : "hidden"}><HomeHero /></Activity>
        <AtCommit name="--home-dock" onCommit={(value) => seen.push(value)} />
      </>
    );
    const { rerender } = render(tree(true));
    beforePaint();
    expect(read("--home-dock")).toBe("0px");
    seen.length = 0;
    rerender(tree(false));
    expect(seen[0]).toBe("");
    beforePaint();
    expect(read("--home-dock")).toBe("");
    // Coming back, it is written after the paint (an effect, not the observer's
    // report before it), so the visitor sees home without waiting for it.
    seen.length = 0;
    rerender(tree(true));
    expect(seen[0]).toBe("");
    expect(read("--home-dock")).toBe("0px");
  });

  it("the section tabs leave <html> alone at their usual height, and publish any other", () => {
    const rect = vi.spyOn(Element.prototype, "getBoundingClientRect");
    const height = (value) => rect.mockReturnValue(/** @type {DOMRect} */ ({ height: value, width: 390, top: 0, bottom: value, left: 0, right: 390, x: 0, y: 0 }));
    const written = vi.spyOn(root.style, "setProperty");
    height(49);
    const { unmount } = render(<SectionAnchorNav items={[{ id: "a", label: "a" }, { id: "b", label: "b" }]} ariaLabel="nav" />);
    beforePaint();
    expect(written).not.toHaveBeenCalled();
    height(97);
    beforePaint();
    expect(read("--section-nav-h")).toBe("97px");
    unmount();
    expect(read("--section-nav-h")).toBe("");
  });
});
