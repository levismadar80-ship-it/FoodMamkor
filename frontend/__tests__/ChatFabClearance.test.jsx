import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

/**
 * MEH-2835 PR 1 — the mobile chat launcher stays put (Sapir 31/10) but never
 * hides content: while it is on screen it publishes --chat-fab-clearance on
 * <html>, --bottom-inset adds it (so a page's last line ends above it), the
 * launcher wears a cream ring (it reads on green), and BackToTop takes the
 * launcher's slot when the launcher is away.
 */

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={typeof href === "string" ? href : "#"} {...rest}>{children}</a>,
}));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn() } }));

import ChatWidget from "@/components/ChatWidget";
import BackToTop from "@/components/BackToTop";

const VAR = "--chat-fab-clearance";
const root = () => document.documentElement.style.getPropertyValue(VAR);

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

beforeEach(() => {
  localStorage.setItem("chatWasOpened", "true");
  document.documentElement.style.removeProperty(VAR);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  localStorage.removeItem("chatWasOpened");
});

describe("ChatWidget publishes --chat-fab-clearance", () => {
  it("mobile, launcher shown → 64px (48px circle + 16px gap); removed on unmount", () => {
    mockMatchMedia(false);
    const { unmount } = render(withIntl(<ChatWidget />));
    expect(screen.getByTestId("chat-launcher")).toBeInTheDocument();
    expect(root()).toBe("64px");
    unmount();
    expect(root()).toBe("");
  });

  it("panel open → 0 (removed); closed again → back to 64px", () => {
    mockMatchMedia(false);
    render(withIntl(<ChatWidget />));
    fireEvent.click(screen.getByTestId("chat-launcher"));
    expect(root()).toBe("");
    fireEvent.click(screen.getByTestId("chat-launcher"));
    expect(root()).toBe("64px");
  });

  // MEH-4300: the desktop reserve is a fixed 72px in globals.css, not this
  // widget's job: a lazy widget that remounts on a route change set it a frame
  // late, and the page grew 72px after Back (spec 58, staging 10/12). So the
  // widget publishes nothing from md up, launcher shown or not.
  it("desktop, launcher shown → not published (the footer's 72px is static CSS)", () => {
    mockMatchMedia(true);
    render(withIntl(<ChatWidget />));
    expect(screen.getByTestId("chat-launcher")).toBeInTheDocument();
    expect(root()).toBe("");
  });

  it("desktop business page (businessOnly, no launcher) → not published", () => {
    mockMatchMedia(true);
    render(withIntl(<ChatWidget businessOnly />));
    expect(screen.queryByTestId("chat-launcher")).toBeNull();
    expect(root()).toBe("");
  });

  // MEH-4282: at 1280 the launcher sat 24px from the bottom, over the cookie
  // banner's «רק הכרחיים». It now clears the banner as it does on phones.
  it("desktop launcher and panel sit above the cookie banner (MEH-4282)", () => {
    mockMatchMedia(true);
    render(withIntl(<ChatWidget />));
    const launcher = screen.getByTestId("chat-launcher");
    expect(launcher.style.bottom).toContain("var(--cookie-banner-h, 0px)");
    expect(launcher.style.bottom).toContain("24px");
    fireEvent.click(launcher);
    const panel = screen.getByRole("dialog");
    expect(panel.style.bottom).toContain("var(--cookie-banner-h, 0px)");
  });

  it("a page that keeps the launcher off phones (hideOnMobile) → not published", () => {
    mockMatchMedia(false);
    render(withIntl(<ChatWidget hideOnMobile />));
    expect(screen.queryByTestId("chat-launcher")).toBeNull();
    expect(root()).toBe("");
  });

  it("on a phone the launcher is light: the green circle under it is the cart (MEH-4821)", () => {
    mockMatchMedia(false);
    render(withIntl(<ChatWidget />));
    const cls = screen.getByTestId("chat-launcher").className.split(/\s+/);
    expect(cls).toEqual(expect.arrayContaining(["bg-surface", "text-primary"]));
    expect(cls).not.toContain("bg-primary");
  });

  it("on desktop the launcher wears a 2px cream ring, so it reads on green surfaces", () => {
    mockMatchMedia(true);
    render(withIntl(<ChatWidget />));
    const cls = screen.getByTestId("chat-launcher").className.split(/\s+/);
    expect(cls).toEqual(expect.arrayContaining(["ring-2", "ring-background"]));
    // Focus must not swap the cream ring for a green one that vanishes on green.
    expect(cls.filter((c) => c.startsWith("focus-visible:ring"))).toEqual([]);
    expect(cls).toEqual(expect.arrayContaining(["focus-visible:outline-2", "focus-visible:outline-offset-2", "focus-visible:outline-text"]));
  });
});

describe("--bottom-inset carries the launcher's room (globals.css)", () => {
  it("the mobile --bottom-inset adds the launcher's var; the site footer swaps it for a fixed 64px (72px from md up)", () => {
    const css = fs.readFileSync(path.resolve(__dirname, "../app/globals.css"), "utf8");
    const decls = [...css.matchAll(/--bottom-inset:\s*([^;]+);/g)].map((m) => m[1]);
    expect(decls).toHaveLength(2);
    expect(decls[0]).toContain("var(--chat-fab-clearance, 0px)");
    // MEH-4300: from md up the inset is the cookie banner only (it also pads
    // <body> on routes without the site footer: dashboard, /admin); the
    // launcher's fixed 72px is the site footer's own, below. A CSS shape, read
    // as text because jsdom applies no media queries.
    expect(decls[1].trim()).toBe("var(--cookie-banner-h, 0px)");
    expect(css).toMatch(/@media \(min-width: 768px\)\s*\{\s*footer\[data-site-footer\]\s*\{\s*padding-bottom:\s*calc\(var\(--bottom-inset\) \+ 72px\);/);
    // The footer still owns the reserve (MEH-2824) — so the extra room is
    // inside the green footer, not a cream strip under it.
    // Below md the launcher's 64px is a constant there too (spec 58: the
    // published var landed after Back and the page grew 64px).
    expect(css).toMatch(/footer\[data-site-footer\]\s*\{\s*padding-bottom:\s*calc\(var\(--bottom-inset\) - var\(--chat-fab-clearance, 0px\) \+ 64px\)/);
  });
});

describe("BackToTop takes the launcher's slot when the launcher is away", () => {
  it("mobile bottom = the launcher's own bottom + max(clearance − 4px, 0) → +60 only while the launcher is shown", () => {
    mockMatchMedia(false);
    window.requestAnimationFrame = (cb) => { cb(); return 0; };
    window.innerHeight = 667;
    window.scrollY = 5000;
    render(withIntl(<BackToTop />));
    act(() => { window.dispatchEvent(new Event("scroll")); });
    const bottom = screen.getByTestId("back-to-top").style.bottom;
    expect(bottom).toContain("max(var(--chat-fab-clearance, 0px) - 4px, 0px)");
    expect(bottom).not.toMatch(/\+ 60px\)/);
  });

  // MEH-4282: the desktop launcher rides above the cookie banner now, so the
  // button stacked over it rides up by the same amount, or the two overlap.
  it("desktop bottom = 84px + the cookie banner's height, like the launcher it stacks on", () => {
    mockMatchMedia(true);
    window.requestAnimationFrame = (cb) => { cb(); return 0; };
    window.innerHeight = 800;
    window.scrollY = 5000;
    render(withIntl(<BackToTop />));
    act(() => { window.dispatchEvent(new Event("scroll")); });
    const bottom = screen.getByTestId("back-to-top").style.bottom;
    expect(bottom).toContain("84px");
    expect(bottom).toContain("var(--cookie-banner-h, 0px)");
  });
});
