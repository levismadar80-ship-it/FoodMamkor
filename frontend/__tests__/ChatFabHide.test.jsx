import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, act, fireEvent, within, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

/**
 * MEH-2835 PR 2 — one mechanism: any element with data-chat-hide hides the
 * MOBILE chat launcher while it intersects the viewport. Hidden = faded out,
 * inert, no pointer events, and --chat-fab-clearance → 0 (so BackToTop takes
 * the launcher's slot). Desktop is unchanged.
 */

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={typeof href === "string" ? href : "#"} {...rest}>{children}</a>,
  usePathname: () => "/",
}));
vi.mock("@/lib/api", () => ({ default: { post: vi.fn() } }));

import ChatWidget from "@/components/ChatWidget";
import CookieBanner from "@/components/CookieBanner";
import InstallPrompt from "@/components/InstallPrompt";

// A controllable IntersectionObserver: the test decides what intersects.
let observers = [];
class FakeIO {
  constructor(cb) { this.cb = cb; this.targets = new Set(); observers.push(this); }
  observe(el) { this.targets.add(el); }
  unobserve(el) { this.targets.delete(el); }
  disconnect() { this.targets.clear(); }
}
const intersect = (el, isIntersecting) =>
  act(() => { for (const o of observers) if (o.targets.has(el)) o.cb([{ target: el, isIntersecting }]); });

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
const clearance = () => document.documentElement.style.getPropertyValue("--chat-fab-clearance");

function renderWithPage(pageAttrs = { "data-chat-hide": "" }) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <form data-testid="page-form" {...pageAttrs} />
      <ChatWidget />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  observers = [];
  window.IntersectionObserver = FakeIO;
  window.requestAnimationFrame = (cb) => { cb(0); return 1; };
  window.cancelAnimationFrame = () => {};
  localStorage.setItem("chatWasOpened", "true");
  document.documentElement.style.removeProperty("--chat-fab-clearance");
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  localStorage.removeItem("chatWasOpened");
});

describe("data-chat-hide (mobile)", () => {
  it("the launcher steps aside while a [data-chat-hide] element intersects, and returns after", () => {
    mockMatchMedia(false);
    renderWithPage();
    const launcher = screen.getByTestId("chat-launcher");
    const form = screen.getByTestId("page-form");
    // MEH-3987: until the observer has answered for the marked element the
    // launcher stays aside. It used to show for one frame and then hide
    // (and reserve 64px and release them) on every page with such an element.
    expect(launcher.style.opacity).toBe("0");
    expect(clearance()).toBe("");
    // A real observer answers for each element right after `observe`.
    intersect(form, false);
    expect(launcher.style.opacity).toBe("1");
    expect(clearance()).toBe("64px");

    intersect(form, true);
    expect(launcher.getAttribute("data-stepped-aside")).toBe("true");
    expect(launcher.style.opacity).toBe("0");
    expect(launcher.style.pointerEvents).toBe("none");
    expect(launcher.style.transition).toContain("150ms");
    expect(launcher.hasAttribute("inert")).toBe(true);
    expect(clearance()).toBe("");

    intersect(form, false);
    expect(launcher.hasAttribute("data-stepped-aside")).toBe(false);
    expect(launcher.style.opacity).toBe("1");
    expect(launcher.hasAttribute("inert")).toBe(false);
    expect(clearance()).toBe("64px");
  });

  it("an element that GAINS data-chat-hide later is watched (the sticky bar toggles its attribute)", async () => {
    mockMatchMedia(false);
    renderWithPage({});
    const form = screen.getByTestId("page-form");
    expect(observers.some((o) => o.targets.has(form))).toBe(false);
    await act(async () => {
      form.setAttribute("data-chat-hide", "");
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(observers.some((o) => o.targets.has(form))).toBe(true);
    intersect(form, true);
    expect(screen.getByTestId("chat-launcher").getAttribute("data-stepped-aside")).toBe("true");
    // …and losing the attribute releases it.
    await act(async () => {
      form.removeAttribute("data-chat-hide");
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(screen.getByTestId("chat-launcher").hasAttribute("data-stepped-aside")).toBe(false);
  });

  it("an open panel stays open — stepping aside applies to the closed launcher only", () => {
    mockMatchMedia(false);
    renderWithPage();
    fireEvent.click(screen.getByTestId("chat-launcher"));
    intersect(screen.getByTestId("page-form"), true);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByTestId("chat-launcher").hasAttribute("data-stepped-aside")).toBe(false);
  });
});

describe("the cookie banner (MEH-3076)", () => {
  it("while the banner is up the phone launcher steps aside; after a choice it is back", async () => {
    mockMatchMedia(false);
    window.ResizeObserver = class { observe() {} disconnect() {} };
    localStorage.removeItem("cookieConsent");
    render(
      <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
        <CookieBanner />
        <ChatWidget />
      </NextIntlClientProvider>,
    );
    const launcher = screen.getByTestId("chat-launcher");
    const banner = screen.getByTestId("cookie-banner");
    intersect(banner, true);
    expect(launcher.getAttribute("data-stepped-aside")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: he.modals.cookie_banner.essential_only }));
    expect(screen.queryByTestId("cookie-banner")).toBeNull();
    // The launcher re-scans on the DOM change.
    await waitFor(() => expect(launcher.hasAttribute("data-stepped-aside")).toBe(false));
    localStorage.removeItem("cookieConsent");
  });
});

describe("the install card (Sapir 22/12)", () => {
  const ua = navigator.userAgent;
  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(navigator, "userAgent", { value: ua, configurable: true });
    localStorage.clear();
  });

  it("while the card is up the phone launcher steps aside; after closing it is back", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    mockMatchMedia(false);
    localStorage.setItem("pwa_visits", "5");
    Object.defineProperty(navigator, "userAgent", {
      value: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
      configurable: true,
    });
    render(
      <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
        <InstallPrompt />
        <ChatWidget />
      </NextIntlClientProvider>,
    );
    await act(async () => { vi.advanceTimersByTime(31000); });
    const launcher = screen.getByTestId("chat-launcher");
    const card = screen.getByRole("dialog", { name: he.modals.install_prompt.aria_label });
    intersect(card, true);
    expect(launcher.getAttribute("data-stepped-aside")).toBe("true");

    fireEvent.click(within(card).getAllByRole("button")[0]);
    await act(async () => {});
    expect(screen.queryByRole("dialog", { name: he.modals.install_prompt.aria_label })).toBeNull();
    expect(launcher.hasAttribute("data-stepped-aside")).toBe(false);
  });
});

describe("desktop is unchanged", () => {
  it("no observer, no fade, even with a [data-chat-hide] element on screen", () => {
    mockMatchMedia(true);
    renderWithPage();
    expect(observers).toHaveLength(0);
    const launcher = screen.getByTestId("chat-launcher");
    expect(launcher.style.opacity).toBe("");
    expect(launcher.hasAttribute("data-stepped-aside")).toBe(false);
  });
});

describe("the marked places (attribute only)", () => {
  // Read from source: these are attribute-only edits on large components whose
  // own suites cover their rendering.
  const fs = require("node:fs");
  const path = require("node:path");
  const src = (rel) => fs.readFileSync(path.resolve(__dirname, "..", rel), "utf8");
  it.each([
    ["the /map mobile shell", "app/[locale]/map/MapClient.jsx", /data-testid="map-mobile-shell" data-chat-hide=""/],
    ["the /settings profile form", "app/[locale]/settings/page.jsx", /<form onSubmit=\{handleSubmit\} data-chat-hide=""/],
    ["the /contact form", "app/[locale]/contact/ContactClient.jsx", /<form onSubmit=\{handleSubmit\} data-chat-hide=""/],
    ["the /recommend form", "app/[locale]/recommend/RecommendClient.jsx", /data-testid="recommend-form" data-chat-hide=""/],
    ["the /about #contact section", "app/[locale]/about/AboutClient.jsx", /id="contact" data-chat-hide=""/],
    ["the business page sticky bar, only while shown", "app/[locale]/producer/[id]/components/StickyContactBar.jsx", /data-chat-hide=\{isBarVisible \? "" : undefined\}/],
  ])("%s carries data-chat-hide", (_, file, re) => {
    expect(src(file)).toMatch(re);
  });
});
