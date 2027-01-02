// Design review 24/12: the admin phone tab strip cut its third tab to one letter.
// One «תפריט» button, drawn into the site header, opens the sidebar's grouped list.
// Cells: queues 0 / many × menu closed / open.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, act, fireEvent, within } from "@testing-library/react";
import { QUEUES } from "@/app/[locale]/admin/queues";

const ZERO = Object.fromEntries(QUEUES.flatMap((q) => [q.stat, q.alsoStat]).filter(Boolean).map((key) => [key, 0]));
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
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: { id: "a1", role: "admin" }, loading: false }),
}));
vi.mock("next-intl", () => ({
  useTranslations: (scope) => (key) => (scope ? `${scope}.${key}` : key),
  useLocale: () => "he",
}));

// Header.jsx draws this on every admin path; the shell portals its button in.
const headerSlot = () => document.getElementById("admin-header-slot");
document.body.appendChild(Object.assign(document.createElement("div"), { id: "admin-header-slot" }));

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
const rows = () => within(screen.getByTestId("admin-menu")).getAllByRole("link");
const hrefs = () => rows().map((a) => a.getAttribute("href"));

describe("admin phone menu", () => {
  beforeEach(() => apiMock.get.mockReset());

  it("closed: the button sits in the header, with no second bar and no sheet", async () => {
    await renderAt("/admin/outreach", ZERO);
    expect(headerSlot().contains(screen.getByTestId("admin-menu-toggle"))).toBe(true);
    expect(screen.queryByTestId("admin-phone-bar")).toBeNull();
    expect(screen.queryByTestId("admin-menu")).toBeNull();
    expect(screen.getByTestId("admin-menu-toggle")).toHaveAttribute("aria-expanded", "false");
  });

  it("open, queues all 0: approvals, reports and every other screen", async () => {
    await renderAt("/admin", ZERO);
    await open();
    expect(hrefs()).toEqual(["/admin", "/admin/producers", "/admin/reports", ...MORE_HREFS]);
  });

  it("open: the rows' words start under the title, their padding is pulled out of the list", async () => {
    await renderAt("/admin", ZERO);
    await open();
    const list = within(screen.getByTestId("admin-menu")).getByRole("navigation");
    expect(list).toHaveClass("-mx-3");
    expect(within(list).getAllByRole("link")[0]).toHaveClass("px-3");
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
    await act(async () => fireEvent.click(rows().find((a) => a.getAttribute("href") === "/admin/users")));
    expect(screen.queryByTestId("admin-menu")).toBeNull();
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
      rerender(<AdminLayout><div>page</div></AdminLayout>);
      expect(screen.queryByTestId("admin-menu"), path).toBeNull();
    }
  });

  // The computer's side menu is longer than the screen: «חיוב» was marked but out of sight.
  it("side menu: the row of the current screen is brought into view, also after a move", async () => {
    const seen = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
    seen.mockClear();
    const shown = () => seen.mock.contexts.map((row) => row.getAttribute("href"));
    const { rerender, AdminLayout } = await renderAt("/admin/billing", ZERO);
    expect(shown()).toEqual(["/admin/billing"]);
    nav.pathname = "/admin/help";
    rerender(<AdminLayout><div>page</div></AdminLayout>);
    expect(shown()).toEqual(["/admin/billing", "/admin/help"]);
    seen.mockRestore();
  });
});
