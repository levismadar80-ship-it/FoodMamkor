// Design review 24/12: the admin phone tab strip cut its third tab to one letter.
// One «תפריט» button opens the sidebar's grouped list; the bar names the page.
// Cells: queues 0 / many × menu closed / open.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, act, fireEvent } from "@testing-library/react";
import { QUEUES } from "@/app/[locale]/admin/queues";

const ZERO = Object.fromEntries(QUEUES.map((q) => [q.stat, 0]));
const MORE_HREFS = [
  "/admin/users", "/admin/content", "/admin/copy", "/admin/outreach", "/admin/reviews",
  "/admin/analytics", "/admin/ai-visibility", "/admin/billing", "/admin/audit-log",
  "/admin/emails", "/admin/social-posts", "/admin/settings", "/admin/help",
];

const apiMock = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: apiMock }));
const nav = vi.hoisted(() => ({ pathname: "/admin" }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, prefetch, ...p }) => <a href={typeof href === "string" ? href : href?.pathname} {...p}>{children}</a>,
  usePathname: () => nav.pathname,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: { id: "a1", role: "admin" }, loading: false }),
}));
vi.mock("next-intl", () => ({
  useTranslations: (scope) => (key) => (scope ? `${scope}.${key}` : key),
  useLocale: () => "he",
}));

async function renderAt(pathname, stats) {
  nav.pathname = pathname;
  apiMock.get.mockImplementation(() => Promise.resolve({ data: { stats, pending_producers: [] } }));
  const { default: AdminLayout } = await import("@/app/[locale]/admin/AdminLayoutClient");
  const view = render(<AdminLayout><div>page</div></AdminLayout>);
  await screen.findByTestId("admin-menu-toggle");
  await act(async () => {});
  return { ...view, AdminLayout };
}
const open = () => act(async () => fireEvent.click(screen.getByTestId("admin-menu-toggle")));
const hrefs = () =>
  Array.from(screen.getByTestId("admin-menu").querySelectorAll("a")).map((a) => a.getAttribute("href"));

describe("admin phone menu", () => {
  beforeEach(() => apiMock.get.mockReset());

  it("closed: the bar names the current page and no sheet is drawn", async () => {
    await renderAt("/admin/outreach", ZERO);
    expect(screen.getByTestId("admin-phone-current")).toHaveTextContent("admin.layout.nav.outreach");
    expect(screen.queryByTestId("admin-menu")).toBeNull();
    expect(screen.getByTestId("admin-menu-toggle")).toHaveAttribute("aria-expanded", "false");
  });

  it("open, queues all 0: approvals, reports and every other screen", async () => {
    await renderAt("/admin", ZERO);
    await open();
    expect(hrefs()).toEqual(["/admin", "/admin/producers", "/admin/reports", ...MORE_HREFS]);
  });

  it("open, every queue with items: all of them are listed", async () => {
    await renderAt("/admin", Object.fromEntries(QUEUES.map((q) => [q.stat, 3])));
    await open();
    expect(hrefs()).toEqual(["/admin", "/admin/producers", ...QUEUES.map((q) => q.href), ...MORE_HREFS]);
  });

  it("the button's count is everything waiting, approvals and queues together", async () => {
    await renderAt("/admin", { ...ZERO, pending_producers: 2, pending_kashrut_requests: 3 });
    expect(screen.getByTestId("admin-menu-toggle").querySelector("span")).toHaveTextContent(/^5$/);
  });

  it("a pick of the screen she is on closes it too", async () => {
    await renderAt("/admin/users", ZERO);
    await open();
    await act(async () => fireEvent.click(screen.getByTestId("admin-menu").querySelector('a[href="/admin/users"]')));
    expect(screen.queryByTestId("admin-menu")).toBeNull();
  });

  it("a screen with no menu entry is not named as another screen", async () => {
    await renderAt("/admin/group-buys", ZERO);
    expect(screen.getByTestId("admin-phone-current")).toHaveTextContent("admin.common.brand_admin");
  });

  it("has a close button", async () => {
    await renderAt("/admin", ZERO);
    await open();
    await act(async () => fireEvent.click(screen.getByTestId("admin-menu-close")));
    expect(screen.queryByTestId("admin-menu")).toBeNull();
  });

  it("closes on the next page and stays closed back on the first", async () => {
    const { rerender, AdminLayout } = await renderAt("/admin", ZERO);
    await open();
    for (const path of ["/admin/users", "/admin"]) {
      nav.pathname = path;
      await act(async () => rerender(<AdminLayout><div>page</div></AdminLayout>));
      expect(screen.queryByTestId("admin-menu"), path).toBeNull();
    }
  });
});
