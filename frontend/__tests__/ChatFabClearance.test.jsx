import { describe, it, expect, vi, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { render, screen, cleanup, act } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

/**
 * What stands at the bottom edge: the footer's fixed room, the back-to-top
 * button and the chat panel, each above the cookie banner (MEH-4282).
 */

vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/",
  Link: ({ href, children, ...rest }) => <a href={typeof href === "string" ? href : "#"} {...rest}>{children}</a>,
}));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn() } }));

import ChatWidget from "@/components/ChatWidget";
import { openSiteChat } from "@/lib/business-chat";
import BackToTop from "@/components/BackToTop";

function mockMatchMedia(desktop) {
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    matches: query.includes("min-width") ? desktop : false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
  }));
}
const withIntl = (ui) => (
  <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
    {ui}
  </NextIntlClientProvider>
);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("the desktop panel sits above the cookie banner (MEH-4282)", () => {
  mockMatchMedia(true);
  render(withIntl(<ChatWidget />));
  act(() => openSiteChat("header"));
  const { bottom } = screen.getByRole("dialog").style;
  expect(bottom).toContain("24px");
  expect(bottom).toContain("var(--cookie-banner-h, 0px)");
});

it("the site footer's room is a constant: 64px, 72px from md up (globals.css, spec 58)", () => {
  // A CSS shape, read as text because jsdom applies no media queries.
  const css = fs.readFileSync(path.resolve(__dirname, "../app/globals.css"), "utf8");
  const decls = [...css.matchAll(/--bottom-inset:\s*([^;]+);/g)].map((m) => m[1].trim());
  expect(decls).toHaveLength(2);
  expect(decls[1]).toBe("var(--cookie-banner-h, 0px)");
  expect(css).toMatch(/footer\[data-site-footer\]\s*\{\s*padding-bottom:\s*calc\(var\(--bottom-inset\) \+ 64px\)/);
  expect(css).toMatch(/@media \(min-width: 768px\)\s*\{\s*footer\[data-site-footer\]\s*\{\s*padding-bottom:\s*calc\(var\(--bottom-inset\) \+ 72px\);/);
});

it.each([
  ["phone", false, "var(--bottom-nav-clearance"],
  ["desktop", true, "84px"],
])("back to top on a %s stands above the bar and the cookie banner", (_label, desktop, base) => {
  mockMatchMedia(desktop);
  window.requestAnimationFrame = (cb) => { cb(); return 0; };
  window.innerHeight = 700;
  window.scrollY = 5000;
  render(withIntl(<BackToTop />));
  act(() => { window.dispatchEvent(new Event("scroll")); });
  const { bottom } = screen.getByTestId("back-to-top").style;
  expect(bottom).toContain(base);
  expect(bottom).toContain("var(--cookie-banner-h, 0px)");
});
