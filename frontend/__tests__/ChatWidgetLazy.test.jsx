import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

// ChatWidgetLazy decides, per route, between three states: the widget with its
// desktop corner button, the widget with no button of its own (the assistant
// button and the search rows open it), and no widget at all. usePathname (from
// @/i18n/navigation) is locale-stripped; mocked so each route can be tried.
const { mockUsePathname } = vi.hoisted(() => ({ mockUsePathname: vi.fn(() => "/") }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children, prefetch, ...p }) => <a href={typeof href === "string" ? href : href?.pathname} {...p}>{children}</a>,  usePathname: mockUsePathname }));

import ChatWidgetLazy from "@/components/ChatWidgetLazy";

// Stub the heavy widget so this smoke test stays deterministic and offline —
// we assert the lazy wrapper mounts and its `next/dynamic` import resolves,
// not ChatWidget's internals (next-intl / api / browser APIs).
vi.mock("@/components/ChatWidget", () => ({
  default: ({ launcher = true }) => <div data-testid="chat-widget-stub" data-launcher={String(launcher)} />,
}));

describe("ChatWidgetLazy", () => {
  beforeEach(() => mockUsePathname.mockReturnValue("/"));

  it("mounts and resolves the lazy ChatWidget without error", async () => {
    render(<ChatWidgetLazy />);
    expect(await screen.findByTestId("chat-widget-stub")).toBeInTheDocument();
  });

  // MEH-4821: these pages keep their corner free (MEH-1168, MEH-1203, the map's
  // legend), but the assistant button in the header opens the chat there too.
  it.each(["/producer/abc-123", "/map", "/map/whatever", "/favorites"])(
    "mounts the widget without a corner button on %s",
    async (route) => {
      mockUsePathname.mockReturnValue(route);
      render(<ChatWidgetLazy />);
      expect(await screen.findByTestId("chat-widget-stub")).toHaveAttribute("data-launcher", "false");
    },
  );

  it.each(["/producers", "/login", "/contact", "/about"])("keeps the corner button on %s", async (route) => {
    mockUsePathname.mockReturnValue(route);
    render(<ChatWidgetLazy />);
    expect(await screen.findByTestId("chat-widget-stub")).toHaveAttribute("data-launcher", "true");
  });

  // MEH-3902: the owner dashboard has its own assistant (OwnerAssistant in
  // the tab row), so the site chat is off on the whole subtree, root included.
  it.each(["/producer/dashboard", "/producer/dashboard/edit", "/producer/dashboard/events/new", "/admin"])(
    "does NOT render the site widget on the owner dashboard or the admin: %s",
    (route) => {
      mockUsePathname.mockReturnValue(route);
      const { container } = render(<ChatWidgetLazy />);
      expect(container).toBeEmptyDOMElement();
    },
  );

  it("still renders on a page that only shares the prefix (/producer/dashboards-help)", async () => {
    mockUsePathname.mockReturnValue("/producer/dashboards-help/x");
    render(<ChatWidgetLazy />);
    expect(await screen.findByTestId("chat-widget-stub")).toBeInTheDocument();
  });
});
