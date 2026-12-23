/**
 * 04/12 (site-wide sweep after the account sheet, MEH-4306): the cookie banner
 * was a dark bg-primary-dark band over the light site. It now sits on the
 * light card, and both answers stay equally visible (consent as easy to refuse
 * as to give, MEH-3196). jsdom has no cascade, so this reads the rendered
 * class list: the tokens are the contract (docs/DESIGN.md).
 * DISCRIMINATION: on the previous banner every case below fails.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import CookieBanner from "@/components/CookieBanner";

vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, ...props }) => (
    <a href={typeof href === "string" ? href : "#"} {...props}>{children}</a>
  ),
}));
vi.mock("next-intl", () => {
  const t = (key) => key;
  t.rich = (key) => key;
  return { useTranslations: () => t };
});
globalThis.ResizeObserver ??= class { observe() {} disconnect() {} };

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const has = (el, cls) => el.classList.contains(cls);

describe("cookie banner surface", () => {
  it("is the site's light card, not a dark band", () => {
    render(<CookieBanner />);
    const banner = screen.getByTestId("cookie-banner");
    expect(has(banner, "bg-surface-card")).toBe(true);
    // light on light: the top hairline and the shadow are what set it off the page
    expect(has(banner, "border-t") && has(banner, "border-border")).toBe(true);
    expect([...banner.classList].some((c) => /^bg-(primary-dark|green-9|green-7)/.test(c))).toBe(false);
  });

  it("both answers carry brand ink a reader can see on the light card", () => {
    render(<CookieBanner />);
    const all = screen.getByTestId("cookie-accept-all");
    const essential = screen.getByTestId("cookie-essential-only");
    // The shared <Button> (ButtonPrimitiveGuard): primary fill and outlined brand border.
    expect(has(all, "bg-action-primary") && has(all, "text-white")).toBe(true);
    expect(has(essential, "text-action-primary") && has(essential, "border-action-primary")).toBe(true);
    // equal weight (MEH-3196): same size and tap height, both with a visible focus ring
    for (const cls of ["!text-xs", "min-h-touch", "focus-ring"]) {
      expect(has(all, cls) && has(essential, cls)).toBe(true);
    }
  });
});
