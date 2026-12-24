import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, act, fireEvent } from "@testing-library/react";
import { QUEUES } from "@/app/[locale]/admin/queues";

/**
 * Design pass 10/12, item 3: the admin phone tab strip keeps the approvals and
 * the live queues inline, and folds the «עוד» section behind one «עוד» toggle
 * whose panel lists the rest. Cells: queues 0 / 1 / many × panel closed / open,
 * plus a «עוד» page (its tab stays in the strip, and leaves the panel).
 * Nothing leaves the nav: every «עוד» item is still a link in the sidebar.
 */

const ZERO = Object.fromEntries(QUEUES.map((q) => [q.stat, 0]));
const MORE_HREFS = [
  "/admin/users",
  "/admin/content",
  "/admin/copy",
  "/admin/outreach",
  "/admin/reviews",
  "/admin/analytics",
  "/admin/ai-visibility", // PR #6544
  "/admin/billing",
  "/admin/audit-log",
  "/admin/emails", // MEH-3404
  "/admin/social-posts", // MEH-3327
  "/admin/settings",
  "/admin/help",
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
  render(<AdminLayout><div>page</div></AdminLayout>);
  const strip = await screen.findByTestId("admin-tab-strip");
  await screen.findByTestId("admin-more-toggle");
  return strip;
}
const hrefsIn = (el) => Array.from(el.querySelectorAll("a")).map((a) => a.getAttribute("href"));
const queueHrefs = QUEUES.map((q) => q.href);

describe("admin phone strip: «עוד» folds behind a toggle", () => {
  beforeEach(() => {
    apiMock.get.mockReset();
  });

  it("queues all 0, closed: strip = home, businesses, reports; no «עוד» item inline; no panel", async () => {
    const strip = await renderAt("/admin", ZERO);
    expect(hrefsIn(strip)).toEqual(["/admin", "/admin/producers", "/admin/reports"]);
    expect(screen.getByTestId("admin-more-toggle")).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByTestId("admin-more-panel")).toBeNull();
  });

  it("one queue with items, open: that queue is inline, the panel lists all eleven «עוד» items", async () => {
    const strip = await renderAt("/admin", { ...ZERO, pending_kashrut_requests: 2 });
    expect(hrefsIn(strip)).toEqual(["/admin", "/admin/producers", "/admin/reports", "/admin/kashrut"]);
    await act(async () => fireEvent.click(screen.getByTestId("admin-more-toggle")));
    expect(screen.getByTestId("admin-more-toggle")).toHaveAttribute("aria-expanded", "true");
    expect(hrefsIn(screen.getByTestId("admin-more-panel"))).toEqual(MORE_HREFS);
  });

  it("every queue with items, closed then open then closed", async () => {
    const all = Object.fromEntries(QUEUES.map((q) => [q.stat, 3]));
    const strip = await renderAt("/admin", all);
    expect(hrefsIn(strip)).toEqual(["/admin", "/admin/producers", ...queueHrefs]);
    const toggle = screen.getByTestId("admin-more-toggle");
    await act(async () => fireEvent.click(toggle));
    expect(hrefsIn(screen.getByTestId("admin-more-panel"))).toHaveLength(MORE_HREFS.length);
    await act(async () => fireEvent.click(toggle));
    expect(screen.queryByTestId("admin-more-panel")).toBeNull();
  });

  it("on a «עוד» page: its tab is first in the strip as the current one, and the panel lists the other ten", async () => {
    const strip = await renderAt("/admin/outreach", ZERO);
    expect(hrefsIn(strip)).toEqual(["/admin/outreach", "/admin", "/admin/producers", "/admin/reports"]);
    expect(within(strip).getByRole("link", { current: "page" })).toHaveAttribute("href", "/admin/outreach");
    await act(async () => fireEvent.click(screen.getByTestId("admin-more-toggle")));
    expect(hrefsIn(screen.getByTestId("admin-more-panel"))).toEqual(MORE_HREFS.filter((h) => h !== "/admin/outreach"));
  });

  it("nothing leaves the phone nav: strip + open panel hold every «עוד» item, on a «עוד» page too", async () => {
    for (const path of ["/admin", "/admin/settings"]) {
      document.body.innerHTML = "";
      const strip = await renderAt(path, ZERO);
      await act(async () => fireEvent.click(screen.getByTestId("admin-more-toggle")));
      const reach = [...hrefsIn(strip), ...hrefsIn(screen.getByTestId("admin-more-panel"))];
      for (const href of MORE_HREFS) expect(reach, `${path}: ${href}`).toContain(href);
    }
  });

  it("on a queue page: the queue's tab leads the strip, once", async () => {
    const strip = await renderAt("/admin/kashrut", { ...ZERO, pending_kashrut_requests: 2 });
    const hrefs = hrefsIn(strip);
    expect(hrefs[0]).toBe("/admin/kashrut");
    expect(hrefs.filter((h) => h === "/admin/kashrut")).toHaveLength(1);
  });

  it("the panel closes on the next page and stays closed back on the first", async () => {
    const { default: AdminLayout } = await import("@/app/[locale]/admin/AdminLayoutClient");
    nav.pathname = "/admin";
    apiMock.get.mockImplementation(() => Promise.resolve({ data: { stats: ZERO, pending_producers: [] } }));
    const { rerender } = render(<AdminLayout><div>page</div></AdminLayout>);
    await screen.findByTestId("admin-tab-strip");
    await act(async () => fireEvent.click(screen.getByTestId("admin-more-toggle")));
    expect(screen.getByTestId("admin-more-panel")).toBeInTheDocument();
    for (const path of ["/admin/users", "/admin"]) {
      nav.pathname = path;
      await act(async () => rerender(<AdminLayout><div>page</div></AdminLayout>));
      expect(screen.queryByTestId("admin-more-panel"), path).toBeNull();
    }
  });

  it("counts never answer: after the wait the strip still has the queues (reports included)", async () => {
    vi.useFakeTimers();
    try {
      nav.pathname = "/admin";
      apiMock.get.mockImplementation(() => new Promise(() => {}));
      const { default: AdminLayout } = await import("@/app/[locale]/admin/AdminLayoutClient");
      render(<AdminLayout><div>page</div></AdminLayout>);
      await act(async () => { vi.advanceTimersByTime(2500); });
      expect(hrefsIn(screen.getByTestId("admin-tab-strip"))).toEqual(["/admin", "/admin/producers", ...queueHrefs]);
    } finally {
      vi.useRealTimers();
    }
  });
});
