/**
 * MEH-4605 #8 â€” the install card rides above the cookie banner.
 *
 * The cookie banner floats at --bottom-nav-clearance + 8px and publishes its
 * live height as --cookie-banner-h (CookieBanner.jsx). Every other bottom
 * float adds that height to its own offset (ChatFabClearance.test.jsx covers
 * the chat launcher). The install card did not: on a 2nd visit with consent
 * still unanswered it opened at clearance + 24px, 16px above the banner's
 * bottom edge, and at z 9997 it hid the banner's text and buttons on a phone
 * (and at md+, where the banner is flush with the viewport and the card sat
 * 24px up).
 *
 * jsdom does no layout, so this reads the two bottom offsets the card is
 * drawn with: each must carry the banner's height term.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";
import { readFileSync } from "node:fs";
import AppliedFilterPill from "@/components/AppliedFilterPill";
import InstallPrompt from "@/components/InstallPrompt";

vi.mock("@/i18n/navigation", () => ({ usePathname: () => "/" }));
vi.mock("next-intl", () => {
  const t = (key) => key;
  t.rich = (key) => key;
  return { useTranslations: () => t };
});

const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  localStorage.setItem("pwa_visits", "5");
  Object.defineProperty(navigator, "userAgent", { value: IPHONE_UA, configurable: true });
  window.matchMedia = vi.fn().mockReturnValue({ matches: false });
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

function shownCardClasses() {
  render(<InstallPrompt />);
  act(() => {
    vi.advanceTimersByTime(31000);
  });
  const card = screen.getByRole("dialog");
  return card.className.split(/\s+/);
}

describe("MEH-4605 Â· the install card clears the cookie banner", () => {
  it("yields to consent and each applied filter until both are gone", () => {
    const styles = readFileSync("app/globals.css", "utf8");
    const rule = styles.match(/(body:has\(\.cookie-banner[^{}]+)\{\s*display: none;/);
    expect(rule).not.toBeNull();
    const selector = rule[1].trim();
    shownCardClasses();
    const card = screen.getByRole("dialog");
    expect(card.matches(selector)).toBe(false);
    const { rerender } = render(<div className="cookie-banner" />);
    expect(card.matches(selector)).toBe(true);
    const city = <AppliedFilterPill label="חיפה" onRemove={() => {}} />;
    rerender(<>{city}<AppliedFilterPill label="משלוח" onRemove={() => {}} /></>);
    expect(card.matches(selector)).toBe(true);
    rerender(city);
    expect(card.matches(selector)).toBe(true);
    rerender(null);
    expect(card.matches(selector)).toBe(false);
  });

  it("phone: its bottom offset is the nav clearance + 24px + the banner's live height", () => {
    const phone = shownCardClasses().filter((c) => c.startsWith("bottom-["));
    expect(phone).toHaveLength(1);
    expect(phone[0]).toContain("var(--bottom-nav-clearance");
    expect(phone[0]).toContain("+24px");
    expect(phone[0]).toContain("var(--cookie-banner-h,0px)");
  });

  it("md+: its bottom offset is 1.5rem above the banner, not 1.5rem from the viewport edge", () => {
    const classes = shownCardClasses();
    expect(classes).not.toContain("md:bottom-6");
    const desktop = classes.filter((c) => c.startsWith("md:bottom-"));
    expect(desktop).toEqual(["md:bottom-[calc(1.5rem+var(--cookie-banner-h,0px))]"]);
  });
});
