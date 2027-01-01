import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen } from "@testing-library/react";

// ChatWidgetLazy decides, per route, between two states: the widget, which waits
// for a request (no page has a floating button), and none at all. usePathname (from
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
    default: function ChatWidgetStub() {
      useBusinessChatRequest(noop, noop); // takes the request, as the real one does
      return <div data-testid="chat-widget-stub" />;
    },
  };
});

describe("ChatWidgetLazy", () => {
  beforeEach(() => {
    mockUsePathname.mockReturnValue("/");
  });
  afterEach(() => vi.restoreAllMocks());

  // Sapir 29/12: the assistant has one fixed place, in the header. The chat's
  // code comes with the first request: mounted with the page it held up /map,
  // where the row that answers «קרוב אליי» then jumped into view.
  it.each(["/", "/producers", "/login", "/producer/abc-123", "/map", "/map/whatever", "/favorites", "/experiences/x", "/producer/dashboards-help/x"])(
    "on %s nothing is drawn until the assistant is asked for",
    async (route) => {
      mockUsePathname.mockReturnValue(route);
      const { container } = render(<ChatWidgetLazy />);
      expect(container).toBeEmptyDOMElement();
      act(() => openSiteChat("header"));
      expect(await screen.findByTestId("chat-widget-stub")).toBeInTheDocument();
    },
  );

  it("once asked for it stays on the next page", async () => {
    const { rerender } = render(<ChatWidgetLazy />);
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
      act(() => openSiteChat("header"));
      expect(container).toBeEmptyDOMElement();
    },
  );
});
