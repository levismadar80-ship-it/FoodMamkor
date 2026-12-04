/**
 * MEH-2109 — the route loaders are gone, so the top bar is the sign that a
 * navigation started. It is fed by Next's onRouterTransitionStart
 * (lib/nav-progress.js): on for a push/replace to another pathname, off when
 * that pathname commits, and NOT back on when the reader then presses Back
 * (rule-5a review, 03/12). Off for Back/Forward and query-only changes.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, act } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

let pathname = "/";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));
import NavigationProgress from "@/components/NavigationProgress";
import { navigationStarted, navigationSettled } from "@/lib/nav-progress";

const ui = () => (
  <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
    <NavigationProgress />
  </NextIntlClientProvider>
);
const bar = () => screen.queryByTestId("nav-progress");

beforeEach(() => {
  pathname = "/";
  window.history.replaceState(null, "", "/");
  navigationSettled();
});

describe("NavigationProgress", () => {
  it("shows on a push to another page and hides when it commits", () => {
    const { rerender } = render(ui());
    expect(bar()).toBeNull();
    act(() => navigationStarted("/some-business", "push"));
    expect(bar()).toBeInTheDocument();
    expect(bar()).toHaveAttribute("aria-label", he.a11y.loading);
    pathname = "/some-business";
    window.history.replaceState(null, "", pathname);
    rerender(ui());
    expect(bar()).toBeNull();
  });

  it("stays off after Back to the page it left", () => {
    const { rerender } = render(ui());
    act(() => navigationStarted("/x", "push"));
    pathname = "/x";
    rerender(ui());
    // Back as the browser does it: no push, the pathname just changes back.
    pathname = "/";
    rerender(ui());
    expect(bar()).toBeNull();
  });

  it.each([
    ["Back/Forward", "/x", "traverse"],
    ["a query-only change", "/?q=1", "push"],
  ])("stays off for %s", (_n, url, type) => {
    render(ui());
    act(() => navigationStarted(url, type));
    expect(bar()).toBeNull();
  });

  it("gives up after 10 s when no page commits", () => {
    vi.useFakeTimers();
    try {
      render(ui());
      act(() => navigationStarted("/x", "replace"));
      expect(bar()).toBeInTheDocument();
      act(() => vi.advanceTimersByTime(10000));
      expect(bar()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
