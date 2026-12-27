import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import Header from "@/components/Header";

// MEH-4467: iOS raises the keyboard only when a field takes focus inside the
// tap itself. Measured 27/12 on a real iPhone 16: the first tap on search after
// each page load (3 of 3) opened the sheet with the field focused and no
// keyboard; the second tap raised it. This file holds ONE test on purpose: a
// second render here would find the sheet already loaded and pass for nothing.

vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: null, logout: vi.fn() }) }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/about",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children, href, prefetch: _p, ...props }) => <a href={typeof href === "string" ? href : "#"} {...props}>{children}</a>,
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/about",
}));
vi.mock("next-intl", () => ({
  useLocale: () => "he",
  useTranslations: () => Object.assign((key) => key, { has: () => true, raw: () => [], rich: (key) => key }),
}));

/** @type {(() => void)[]} */
const idle = [];
beforeAll(() => {
  window.requestIdleCallback = (cb) => idle.push(cb);
  window.cancelIdleCallback = () => {};
});

describe("the first tap on the header search", () => {
  it("puts the cursor in the field inside the tap, once the page has been idle", async () => {
    render(<Header />);
    await act(async () => {
      idle.forEach((cb) => cb());
      await import("@/components/HeaderSearchSheet");
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(screen.queryByTestId("header-search-sheet")).toBeNull();

    // No await from here on: whatever needs another turn is too late for iOS.
    fireEvent.click(screen.getByTestId("header-search-mobile"));
    const sheet = screen.queryByTestId("header-search-sheet");
    expect(sheet).not.toBeNull();
    expect(document.activeElement).toBe(sheet.querySelector("[data-autofocus]"));
  });
});
