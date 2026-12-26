import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen } from "@testing-library/react";

// ChatWidgetLazy decides, per route, between three states: the widget with its
// desktop corner button, the widget with no button of its own (the assistant
// button and the search rows open it), and no widget at all. usePathname (from
// @/i18n/navigation) is locale-stripped; mocked so each route can be tried.
const { mockUsePathname } = vi.hoisted(() => ({ mockUsePathname: vi.fn(() => "/") }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children, prefetch, ...p }) => <a href={typeof href === "string" ? href : href?.pathname} {...p}>{children}</a>,  usePathname: mockUsePathname }));

import ChatWidgetLazy from "@/components/ChatWidgetLazy";
import { openSiteChat } from "@/lib/business-chat";

// Stub the heavy widget so this smoke test stays deterministic and offline —
// we assert the lazy wrapper mounts and its `next/dynamic` import resolves,
// not ChatWidget's internals (next-intl / api / browser APIs).
vi.mock("@/components/ChatWidget", async () => {
  const { useBusinessChatRequest } = await import("@/lib/business-chat");
  const noop = () => {};
  return {
    default: function ChatWidgetStub({ launcher = true }) {
      useBusinessChatRequest(noop, noop); // takes the request, as the real one does
      return <div data-testid="chat-widget-stub" data-launcher={String(launcher)} />;
    },
  };
});

const setWidth = (wide) =>
  vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
    matches: wide && query.includes("min-width"), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }));

describe("ChatWidgetLazy", () => {
  beforeEach(() => {
    mockUsePathname.mockReturnValue("/");
    setWidth(true);
  });
  afterEach(() => vi.restoreAllMocks());

  it("mounts and resolves the lazy ChatWidget without error", async () => {
    render(<ChatWidgetLazy />);
    expect(await screen.findByTestId("chat-widget-stub")).toBeInTheDocument();
  });

  // MEH-4821: these pages keep their corner free (MEH-1168, MEH-1203, the map's
  // legend), but the assistant button in the header opens the chat there too.
  // The chat's code comes with the first request: mounted with the page it held
  // up /map, where the row that answers «קרוב אליי» then jumped into view.
  it.each(["/producer/abc-123", "/map", "/map/whatever", "/favorites"])(
    "on %s the widget waits for a request, and comes without a corner button",
    async (route) => {
      mockUsePathname.mockReturnValue(route);
      const { container } = render(<ChatWidgetLazy />);
      expect(container).toBeEmptyDOMElement();
      act(() => openSiteChat("header"));
      expect(await screen.findByTestId("chat-widget-stub")).toHaveAttribute("data-launcher", "false");
    },
  );

  it.each(["/producers", "/login", "/contact", "/about"])("keeps the corner button on %s", async (route) => {
    mockUsePathname.mockReturnValue(route);
    render(<ChatWidgetLazy />);
    expect(await screen.findByTestId("chat-widget-stub")).toHaveAttribute("data-launcher", "true");
  });

  it("on a phone no page loads the chat before it is asked for; it then stays on the next page", async () => {
    setWidth(false);
    const { container, rerender } = render(<ChatWidgetLazy />);
    expect(container).toBeEmptyDOMElement();
    act(() => openSiteChat("header"));
    expect(await screen.findByTestId("chat-widget-stub")).toBeInTheDocument();
    mockUsePathname.mockReturnValue("/about");
    rerender(<ChatWidgetLazy />);
    expect(screen.getByTestId("chat-widget-stub")).toBeInTheDocument();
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
