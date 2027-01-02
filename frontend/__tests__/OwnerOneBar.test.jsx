// The owner's dashboard from 1280: one bar, in the site header (Sapir
// 02/01/2027, as Airbnb's host side). Below it: a row of its own.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";

vi.mock("next-intl", () => ({ useTranslations: () => (key) => key, useLocale: () => "he", useMessages: () => ({}) }));
vi.mock("@/i18n/navigation", () => ({
  usePathname: () => "/producer/dashboard",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  Link: ({ children, href, prefetch: _p, ...props }) => <a href={href} {...props}>{children}</a>,
}));
const auth = vi.hoisted(() => ({ user: null }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: auth.user, loading: false }) }));
vi.mock("@/hooks/useWhatsNew", () => ({ useNewTools: () => [] }));
vi.mock("@/lib/use-orders-tab", () => ({ useOrdersTab: () => ({ visible: true, pending: 2 }) }));
vi.mock("@/lib/mobile-discovery-toolbar", () => ({ useMobileDiscoveryToolbar: () => {} }));
vi.mock("@/components/owner-assistant/OwnerAssistant", () => ({ default: () => <button type="button" data-testid="assistant" /> }));

import DashboardLayout from "@/app/[locale]/producer/dashboard/DashboardLayoutClient";
import { HEADER_TABS_SLOT, ONE_BAR } from "@/lib/owner-bar";

const OWNER = { role: "producer", producer_id: "p-1", producer_status: "approved" };
let slot;
const atWidth = (wide) => vi.stubGlobal("matchMedia", (query) => ({
  matches: query === ONE_BAR ? wide : true, addEventListener() {}, removeEventListener() {},
}));
beforeEach(() => {
  slot = document.createElement("div");
  slot.id = HEADER_TABS_SLOT;
  document.body.append(slot);
});
afterEach(() => { slot.remove(); vi.unstubAllGlobals(); });

describe("the owner's bar", () => {
  it("from 1280 the tabs are in the header, once, with the assistant and the waiting count", () => {
    atWidth(true);
    auth.user = OWNER;
    render(<DashboardLayout><div /></DashboardLayout>);
    expect(screen.getAllByRole("navigation")).toHaveLength(1);
    expect(within(slot).getByTestId("dashboard-tab-overview")).toHaveAttribute("aria-current", "page");
    expect(within(slot).getByTestId("dashboard-tab-orders")).toHaveTextContent("2");
    expect(screen.getAllByTestId("assistant")).toHaveLength(1);
  });

  it("below it they keep a row of their own", () => {
    atWidth(false);
    auth.user = OWNER;
    render(<DashboardLayout><div /></DashboardLayout>);
    expect(slot).toBeEmptyDOMElement();
    expect(screen.getAllByTestId("dashboard-tab-overview")).toHaveLength(1);
    expect(screen.getByTestId("dashboard-view-page")).toHaveAttribute("href", "/producer/p-1");
  });

  it("order staff have one screen, so no tabs at any width", () => {
    for (const wide of [true, false]) {
      atWidth(wide);
      auth.user = { role: "user", staff_of: { id: "p-1" } };
      const view = render(<DashboardLayout><div /></DashboardLayout>);
      expect(slot).toBeEmptyDOMElement();
      expect(screen.queryByTestId("dashboard-tab-overview")).toBeNull();
      view.unmount();
    }
  });

  it("an organizer has her three tabs in the header", () => {
    atWidth(true);
    auth.user = { ...OWNER, producer_kind: "organizer" };
    render(<DashboardLayout><div /></DashboardLayout>);
    expect(within(slot).getAllByRole("link")).toHaveLength(3);
  });
});
