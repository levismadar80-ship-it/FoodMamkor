/**
 * MEH-2109 — the route loaders are gone, so the top bar is the only sign that
 * a link click worked: it shows on a click to another page of the site and
 * goes away when the new pathname commits. It stays off for a modified click,
 * a new tab, another site and a link to the same pathname.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";

let pathname = "/";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));
import NavigationProgress from "@/components/NavigationProgress";

function page(href, extra = {}) {
  return (
    <>
      <NavigationProgress />
      <a href={href} {...extra} onClick={(e) => e.preventDefault()}>go</a>
    </>
  );
}

beforeEach(() => {
  pathname = "/";
  window.history.replaceState(null, "", "/");
});

describe("NavigationProgress", () => {
  it("shows on a click to another page and hides when it commits", () => {
    const { rerender } = render(page("/he/some-business"));
    expect(screen.queryByTestId("nav-progress")).toBeNull();
    fireEvent.click(screen.getByText("go"));
    expect(screen.getByTestId("nav-progress")).toBeInTheDocument();
    pathname = "/he/some-business";
    rerender(page("/he/some-business"));
    expect(screen.queryByTestId("nav-progress")).toBeNull();
  });

  it.each([
    ["a ctrl-click", "/he/x", {}, { ctrlKey: true }],
    ["a new tab", "/he/x", { target: "_blank" }, {}],
    ["another site", "https://example.org/x", {}, {}],
    ["the same pathname with a query", "/?q=1", {}, {}],
  ])("stays off for %s", (_name, href, attrs, click) => {
    render(page(href, attrs));
    fireEvent.click(screen.getByText("go"), click);
    expect(screen.queryByTestId("nav-progress")).toBeNull();
  });

  it("gives up after 10 s when no page commits", () => {
    vi.useFakeTimers();
    try {
      render(page("/he/x"));
      fireEvent.click(screen.getByText("go"));
      expect(screen.getByTestId("nav-progress")).toBeInTheDocument();
      act(() => vi.advanceTimersByTime(10000));
      expect(screen.queryByTestId("nav-progress")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
