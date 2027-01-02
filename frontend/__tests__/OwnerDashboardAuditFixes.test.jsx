/**
 * MEH-2429 — owner-dashboard audit fixes (27/10 staging walk-through).
 *
 * Each case asserts what the owner SEES, and each fails on the pre-fix code:
 *   - the tab bar at 375 used `overflow-x-auto` + shrink-0 tabs, so the 4th
 *     tab was clipped and "צפייה בחנות" sat off-screen; the view link had no
 *     accessible name of its own (its text was the only label).
 *   - Tools and Insights rendered no <h1>.
 *   - a location row's actions were 16px icons on the same line as a
 *     `truncate`d name.
 *   - the holiday hint's CTA linked to /producer/dashboard — the page it is on.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";

vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() },
}));
// MEH-2916: `producer_status` decides where «צפייה בדף» points, so the fixture
// has to say which business this is. Approved keeps every cell in this file
// aimed at the live public page, which is what they were written against; the
// unapproved case is a cell of its own below.
const stableUser = {
  id: 1,
  role: "producer",
  producer_id: "p-1",
  producer_status: "approved",
};
// Mutable holder so one cell can vary the business's status without changing
// what every other cell in this file sees. Same shape as the `pathnameRef` in
// __tests__/BottomNav.test.jsx; the closure reads it at call time.
const userRef = { current: stableUser };
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: userRef.current, loading: false }),
}));
const stableRouter = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({
  useRouter: () => stableRouter,
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => stableRouter,
  usePathname: () => "/producer/dashboard",
  Link: ({ href, children, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>
      {children}
    </a>
  ),
}));
const { holidayRef } = vi.hoisted(() => ({ holidayRef: { current: null } }));
vi.mock("@/lib/holidays", () => ({ getUpcomingHoliday: () => holidayRef.current }));

import DashboardLayout from "@/app/[locale]/producer/dashboard/DashboardLayoutClient";
import ToolsPage from "@/app/[locale]/producer/dashboard/tools/page";
import InsightsPage from "@/app/[locale]/producer/dashboard/insights/page";
import OverviewPage from "@/app/[locale]/producer/dashboard/page";
import LocationsEditor from "@/components/dashboard/edit/LocationsEditor";

const nav = he.dashboard.producer.nav;
const zero = { last_7d: 0, last_30d: 0, total: 0 };
const analytics = {
  profile_views: zero,
  search_appearances: zero,
  whatsapp_clicks: zero,
  contact_clicks: zero,
  follower_count: 0,
  new_followers_this_week: 0,
  average_rating: 0,
  total_reviews: 0,
  views_by_day: [],
  top_cities: [],
  conversion_rate: 0,
};

function renderIntl(ui) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      {ui}
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  holidayRef.current = null;
  api.get.mockImplementation((url) => {
    if (url === "/producers/me/analytics") return Promise.resolve({ data: analytics });
    if (url === "/producers/me/dashboard")
      return Promise.resolve({
        data: { producer: { id: "p-1", name: "עסק", status: "approved", slug: "esek" } },
      });
    if (url === "/producers/me") return Promise.resolve({ data: { id: "p-1", status: "approved" } });
    if (url === "/producers/me/locations")
      return Promise.resolve({
        data: [
          { id: "l1", label: "המאפייה (הסניף המרכזי)", kind: "branch", city: "זכרון יעקב", is_primary: true },
          { id: "l2", label: "איסוף — מרכז זכרון", kind: "pickup", city: "זכרון יעקב", is_primary: false },
        ],
      });
    return Promise.resolve({ data: [] });
  });
});

describe("dashboard tab bar at phone width (MEH-2429 §10)", () => {
  it("tabs share the row instead of scrolling, and the view link has its own name", () => {
    renderIntl(
      <DashboardLayout>
        <div />
      </DashboardLayout>,
    );
    const tabs = ["overview", "edit", "insights", "tools"].map((k) => screen.getByTestId(`dashboard-tab-${k}`));
    // MEH-4467: shares follow label length; equal shares ran two words together at 320.
    for (const tab of tabs) expect(tab.className).toMatch(/\bflex-auto\b/);
    // A short label («כלים») gets a full 44px target from 360px up; at 320 six
    // such targets do not fit. Measured: the row fits at 320, 360 and 390.
    for (const tab of tabs) expect(tab.className).toContain("min-[360px]:min-w-11");
    // The row itself no longer scrolls horizontally on phones.
    expect(tabs[0].parentElement.className).not.toMatch(/overflow-x-auto/);
    const view = screen.getByTestId("dashboard-view-page");
    expect(view).toHaveAttribute("aria-label", nav.view_page);
    expect(view).toHaveAttribute("href", "/producer/p-1");
    // MEH-3745: a bare eye was not read as "my page" — the word shows on a
    // phone too, under the icon like the tabs beside it.
    const label = screen.getByTestId("dashboard-view-page-label");
    expect(label).toHaveTextContent(nav.view_page);
    expect(label.className).not.toMatch(/\bhidden\b/);
  });

  // MEH-2916 (pilot A4): the same link, for a business that is not approved
  // yet. /producer/{id} is a real 404 for its own SSR fetch — the owner's own
  // page told her «בית העסק הזה לא נמצא» — so while she waits it points at
  // the dashboard preview, which fetches with her token on the client.
  it("«צפייה בדף» points at the preview while the business is unapproved", () => {
    userRef.current = { ...stableUser, producer_status: "pending" };
    renderIntl(
      <DashboardLayout>
        <div />
      </DashboardLayout>,
    );
    const view = screen.getByTestId("dashboard-view-page");
    expect(view).toHaveAttribute("href", "/producer/dashboard/preview");
    // The name is unchanged: she is still going to look at her page.
    expect(view).toHaveAttribute("aria-label", nav.view_page);
    userRef.current = stableUser; // leave the file as this cell found it
  });
});

describe("page headings (MEH-2429 §14)", () => {
  it("Tools has an h1 with the tab's label", async () => {
    renderIntl(<ToolsPage />);
    expect(await screen.findByRole("heading", { level: 1, name: nav.tools })).toBeInTheDocument();
  });

  it("Insights has an h1 with the tab's label", async () => {
    renderIntl(<InsightsPage />);
    expect(await screen.findByRole("heading", { level: 1, name: nav.insights })).toBeInTheDocument();
  });
});

describe("location rows (MEH-2429 §16)", () => {
  it("names are not truncated; edit and ⋮ are 44px targets, delete is inside the ⋮", async () => {
    renderIntl(<LocationsEditor />);
    const name = await screen.findByText("איסוף — מרכז זכרון");
    expect(name.className).not.toMatch(/\btruncate\b/);
    const targets = [...screen.getAllByLabelText(he.settings.locations.edit_aria), ...screen.getAllByRole("button", { name: /^אפשרויות עבור/ })];
    for (const b of targets) {
      expect(b.className).toMatch(/\b(min-h-(touch|11)|size-touch)\b/); // size-touch: 44 by 44
      expect(b.className).toMatch(/\b(min-w-(touch|11)|size-touch)\b/);
    }
    expect(screen.queryByLabelText(he.settings.locations.delete_aria)).toBeNull();
  });
});

describe("holiday hint CTA (MEH-2429 §5)", () => {
  it("goes to the products card, not back to the overview it sits on", async () => {
    // MEH-2741: the hint text is `holidays.<key>.dashboard_hint` in messages.
    holidayRef.current = { key: "chanuka", icon: "Flame" };
    renderIntl(<OverviewPage />);
    expect(await screen.findByText(he.holidays.chanuka.dashboard_hint)).toBeTruthy();
    const cta = await screen.findByRole("link", { name: he.dashboard.producer.holiday_catalog_cta });
    expect(cta).toHaveAttribute("href", "/producer/dashboard/edit#products");
    const groupBuy = screen.getByRole("link", { name: he.dashboard.producer.holiday_group_buy_cta });
    expect(groupBuy).toHaveAttribute("href", "/producer/dashboard/group-buys");
  });

  it("MEH-4467: a host with only workshops goes to the new-workshop form", async () => {
    holidayRef.current = { key: "chanuka", icon: "Flame" };
    const answer = api.get.getMockImplementation();
    const workshops = { products: [], owner_experiences_count: 1 };
    api.get.mockImplementation(async (url) => {
      const { data } = await answer(url);
      if (url === "/producers/me") return { data: { ...data, ...workshops } };
      if (url === "/producers/me/dashboard") return { data: { ...data, producer: { ...data.producer, ...workshops } } };
      return { data };
    });
    renderIntl(<OverviewPage />);
    const cta = await screen.findByRole("link", { name: he.dashboard.producer.holiday_workshop_cta });
    expect(cta).toHaveAttribute("href", "/producer/dashboard/experiences/new");
    expect(screen.queryByText(he.dashboard.producer.holiday_catalog_cta)).toBeNull();
    expect(screen.queryByText(he.dashboard.producer.holiday_group_buy_cta)).toBeNull();
  });
});
