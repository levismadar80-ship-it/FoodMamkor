import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

// MEH-1168 P3 + map-quality PR 3: ChatWidgetLazy suppresses the FAB on the
// producer detail route AND on /map (all locales). usePathname (from
// @/i18n/navigation) is locale-stripped; mock it so the wrapper can be
// exercised per route without pulling in next-intl navigation internals.
const { mockUsePathname } = vi.hoisted(() => ({ mockUsePathname: vi.fn(() => "/") }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children, prefetch, ...p }) => <a href={typeof href === "string" ? href : href?.pathname} {...p}>{children}</a>,  usePathname: mockUsePathname }));

import ChatWidgetLazy from "@/components/ChatWidgetLazy";

// Stub the heavy widget so this smoke test stays deterministic and offline —
// we assert the lazy wrapper mounts and its `next/dynamic` import resolves,
// not ChatWidget's internals (next-intl / api / browser APIs).
vi.mock("@/components/ChatWidget", () => ({
  default: ({ hideOnMobile, businessOnly }) => (
    <div
      data-testid="chat-widget-stub"
      data-hide-on-mobile={hideOnMobile ? "true" : "false"}
      data-business-only={businessOnly ? "true" : "false"}
    />
  ),
}));

describe("ChatWidgetLazy", () => {
  beforeEach(() => mockUsePathname.mockReturnValue("/"));

  it("mounts and resolves the lazy ChatWidget without error", async () => {
    render(<ChatWidgetLazy />);
    expect(await screen.findByTestId("chat-widget-stub")).toBeInTheDocument();
  });

  it("does NOT render the widget on /map (FAB vs legend-toggle collision)", () => {
    mockUsePathname.mockReturnValue("/map");
    const { container } = render(<ChatWidgetLazy />);
    expect(container).toBeEmptyDOMElement();
  });

  it("does NOT render on /map subroutes either", () => {
    mockUsePathname.mockReturnValue("/map/whatever");
    const { container } = render(<ChatWidgetLazy />);
    expect(container).toBeEmptyDOMElement();
  });

  // MEH-3489: the business page mounts the widget in businessOnly mode — no
  // floating button (MEH-1168 stays), the page's own button opens it.
  it("mounts the widget without a launcher on the producer detail route (/producer/[id])", async () => {
    mockUsePathname.mockReturnValue("/producer/abc-123");
    render(<ChatWidgetLazy />);
    const stub = await screen.findByTestId("chat-widget-stub");
    expect(stub).toHaveAttribute("data-business-only", "true");
  });

  it("keeps the site widget a full launcher everywhere else", async () => {
    mockUsePathname.mockReturnValue("/producers");
    render(<ChatWidgetLazy />);
    expect(await screen.findByTestId("chat-widget-stub")).toHaveAttribute("data-business-only", "false");
  });

  // MEH-3902: the owner dashboard has its own assistant (OwnerAssistant in
  // the tab row), so the site chat is off on the whole subtree, root included.
  it.each(["/producer/dashboard", "/producer/dashboard/edit", "/producer/dashboard/events/new"])(
    "does NOT render the site widget on the owner dashboard %s",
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

  // MEH-1203: the FAB overlapped the first card of the 2-col favorites grid.
  it("does NOT render the widget on /favorites (FAB vs first card)", () => {
    mockUsePathname.mockReturnValue("/favorites");
    const { container } = render(<ChatWidgetLazy />);
    expect(container).toBeEmptyDOMElement();
  });

  // MEH-2512: on phones the launcher sat over primary form buttons (login
  // submit, register preflight, password field, contact input). Form pages
  // ask the widget to skip mobile; desktop keeps it.
  it.each([
    "/login",
    "/register",
    "/register/producer",
    "/forgot-password",
    "/reset-password",
    "/contact",
    "/oauth/authorize",
    "/claim/abc",
    "/owner-invite/abc",
    "/staff-invite/abc",
    "/freshness/confirm",
  ])(
    "asks the widget to hide on mobile on the form page %s",
    async (route) => {
      mockUsePathname.mockReturnValue(route);
      render(<ChatWidgetLazy />);
      expect(await screen.findByTestId("chat-widget-stub")).toHaveAttribute("data-hide-on-mobile", "true");
    },
  );

  it("does not match a path that only shares a prefix (/contact-us/faq)", async () => {
    // two segments: a single-segment "/contact-us" is slug-shaped and would be
    // gated as a business page (isProducerDetail), proving nothing here.
    mockUsePathname.mockReturnValue("/contact-us/faq");
    render(<ChatWidgetLazy />);
    expect(await screen.findByTestId("chat-widget-stub")).toHaveAttribute("data-hide-on-mobile", "false");
  });

  it("does not ask it on a content page (control)", async () => {
    mockUsePathname.mockReturnValue("/about");
    render(<ChatWidgetLazy />);
    expect(await screen.findByTestId("chat-widget-stub")).toHaveAttribute("data-hide-on-mobile", "false");
  });
});
