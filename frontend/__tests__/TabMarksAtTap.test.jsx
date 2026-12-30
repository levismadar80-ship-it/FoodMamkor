// MEH-4467: the tabs of the owner dashboard and the admin list mark the page on
// its way from the tap on. Until 30/12/2026 they kept the old one marked until the
// new page opened, almost 2 s on a slow connection.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within, act, waitFor } from "@testing-library/react";
import { navigationSettled, navigationStarted } from "@/lib/nav-progress";

const nav = vi.hoisted(() => ({ pathname: "" }));
const auth = vi.hoisted(() => ({ user: /** @type {any} */ (null) }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: auth.user, loading: false, logout: vi.fn() }) }));
vi.mock("next-intl", () => ({ useTranslations: (scope) => (key) => (scope ? `${scope}.${key}` : key), useLocale: () => "he", useMessages: () => ({}) }));
vi.mock("@/lib/mobile-discovery-toolbar", () => ({ useMobileDiscoveryToolbar: () => {} }));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(() => Promise.resolve({ data: { stats: {}, pending_producers: [] } })) } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/i18n/navigation", async () => ({
  usePathname: () => nav.pathname,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  Link: (await import("./helpers/plain-link")).PlainLink,
}));

import AdminLayout from "@/app/[locale]/admin/AdminLayoutClient";
import DashboardLayout from "@/app/[locale]/producer/dashboard/DashboardLayoutClient";

const AREAS = [
  { name: "owner dashboard", Layout: DashboardLayout, user: { role: "producer", producer_id: "p", producer_kind: "producer" },
    from: "/producer/dashboard", to: "/producer/dashboard/tools", marked: "border-primary" },
  { name: "admin", Layout: AdminLayout, user: { id: "a", role: "admin" }, from: "/admin/users", to: "/admin/content", marked: "bg-primary" },
];

describe.each(AREAS)("$name: the mark moves at the tap", ({ Layout, user, from, to, marked }) => {
  const link = (href) =>
    /** @type {HTMLElement} */ (screen.getAllByRole("navigation").flatMap((bar) => within(bar).queryAllByRole("link")).find((a) => a.getAttribute("href") === href));
  const isMarked = (href) => link(href).className.split(" ").includes(marked);
  const show = async () => {
    render(<Layout><div /></Layout>);
    await waitFor(() => expect(link(from)).toBeInTheDocument());
  };
  beforeEach(() => { auth.user = user; nav.pathname = from; });
  afterEach(() => act(() => navigationSettled()));

  it.each(["", "/en"])("marks the page on its way, with the address prefix «%s»", async (prefix) => {
    await show();
    expect([isMarked(from), isMarked(to)]).toEqual([true, false]);
    act(() => navigationStarted(prefix + to, "push"));
    expect([isMarked(from), isMarked(to)]).toEqual([false, true]);
    // The open page is still the old one, and a screen reader is told so.
    expect(link(from)).toHaveAttribute("aria-current", "page");
    expect(link(to)).not.toHaveAttribute("aria-current");
  });

  it("goes back to the open page when the new one never comes", async () => {
    await show();
    act(() => navigationStarted(to, "push"));
    act(() => navigationSettled());
    expect([isMarked(from), isMarked(to)]).toEqual([true, false]);
  });

  it("keeps its mark on the way to a page outside the area", async () => {
    await show();
    act(() => navigationStarted("/map", "push"));
    expect(isMarked(from)).toBe(true);
  });
});
