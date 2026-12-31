/**
 * MEH-2430 — owner-dashboard information that misled (27/10 staging audit).
 *
 * What the owner sees, not which lines changed. Every case below fails on the
 * pre-fix code:
 *   - a past event rendered «פעיל» with a «ביטול» button;
 *   - a past approved experience rendered «מאושרת» with «ביטול»;
 *   - an open group buy past its deadline rendered «פתוחה»;
 *   - the Overview rendered a «בעלת עסק השבוע» badge for a feature that does
 *     not exist, and a conversion line mixing a 30-day window into 7-day KPIs.
 * Future rows are the controls: they must keep their old badges and actions,
 * so "everything now says הסתיים" cannot pass.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within, waitFor, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import { uuidFor } from "./helpers/contract-row";
import { israelToday } from "@/lib/israel-date";

vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() },
}));
const ROUTER = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ROUTER,
  usePathname: () => "/producer/dashboard",
  Link: ({ href, children, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>
      {children}
    </a>
  ),
}));
const AUTH = { user: { id: "u1", role: "producer", producer_id: "p1" }, loading: false };
vi.mock("@/lib/auth-context", () => {
  const useAuth = () => AUTH;
  return { useAuth, useOptionalAuth: useAuth };
});
vi.mock("@/lib/toast", () => ({ showToast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/holidays", () => ({ getUpcomingHoliday: () => null }));

import EventsPage from "@/app/[locale]/producer/dashboard/events/page";
import ExperiencesPage from "@/app/[locale]/producer/dashboard/experiences/page";
import GroupBuysPage from "@/app/[locale]/producer/dashboard/group-buys/page";
import OverviewPage from "@/app/[locale]/producer/dashboard/page";

const P = he.dashboard.producer;
const PAST = "2020-01-01";
const FUTURE = "2099-01-01";

function renderIntl(ui) {
  return render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      {ui}
    </NextIntlClientProvider>,
  );
}

const rowOf = (title) => screen.getByText(title).closest("li");
// MEH-4467: cancel / reactivate / delete sit in the row's ⋮; read its items, then close it.
const menuOf = (title) => {
  fireEvent.click(within(rowOf(title)).getByRole("button", { name: `אפשרויות עבור: ${title}` }));
  const names = screen.getAllByRole("menuitem").map((el) => el.textContent);
  fireEvent.keyDown(window, { key: "Escape" });
  return names;
};

beforeEach(() => vi.clearAllMocks());

describe("events list (MEH-2430 §1)", () => {
  it("a past event says «הסתיים» and offers no cancel; a future one is unchanged", async () => {
    api.get.mockResolvedValue({
      data: [
        { id: "e1", title: "אירוע שעבר", event_date: PAST, city: "חיפה", is_active: true },
        { id: "e2", title: "אירוע שיבוא", event_date: FUTURE, city: "חיפה", is_active: true },
      ],
    });
    renderIntl(<EventsPage />);
    await waitFor(() => screen.getByText("אירוע שעבר"));

    const past = within(rowOf("אירוע שעבר"));
    expect(past.getByText(P.manage_events.badge_past)).toBeInTheDocument();
    expect(past.queryByText(P.manage_events.badge_active)).not.toBeInTheDocument();
    expect(menuOf("אירוע שעבר")).not.toContain(P.manage_events.action_cancel);

    const future = within(rowOf("אירוע שיבוא"));
    expect(future.getByText(P.manage_events.badge_active)).toBeInTheDocument();
    expect(menuOf("אירוע שיבוא")).toContain(P.manage_events.action_cancel);
  });

  // The boundary: an event dated today (Israel calendar) is still on, so a
  // `<=` in place of `<` turns this red.
  it("an event dated today is not «הסתיים»", async () => {
    api.get.mockResolvedValue({
      data: [{ id: "e3", title: "אירוע היום", event_date: israelToday(), city: "חיפה", is_active: true }],
    });
    renderIntl(<EventsPage />);
    await waitFor(() => screen.getByText("אירוע היום"));

    const today = within(rowOf("אירוע היום"));
    expect(today.queryByText(P.manage_events.badge_past)).not.toBeInTheDocument();
    expect(menuOf("אירוע היום")).toContain(P.manage_events.action_cancel);
  });
});

describe("experiences list (MEH-2430 §1)", () => {
  it("sent back or turned down: the row says why, and an approved one keeps old notes to itself", async () => {
    const row = { event_date: FUTURE, city: "חיפה", is_active: true };
    api.get.mockResolvedValue({
      data: [
        { ...row, id: "x1", title: "חסר מחיר", status: "changes_requested", admin_feedback: "כתבו מחיר למשתתף" },
        { ...row, id: "x2", title: "לא מתאימה", status: "rejected", rejection_reason: "הסדנה לא קשורה לאוכל" },
        { ...row, id: "x3", title: "עלתה", status: "approved", admin_feedback: "הערה ישנה" },
      ],
    });
    renderIntl(<ExperiencesPage />);
    await screen.findByText("חסר מחיר");
    const note = (title) => within(rowOf(title)).queryByTestId("team-note")?.textContent ?? null;
    expect(note("חסר מחיר")).toBe(`${he.recipes.dashboard.notes_needs_revision} כתבו מחיר למשתתף`);
    expect(note("לא מתאימה")).toBe(`${he.recipes.dashboard.notes_rejected} הסדנה לא קשורה לאוכל`);
    expect(note("עלתה")).toBeNull();
    // What to fix is read before the button that opens the edit form.
    const toFix = within(rowOf("חסר מחיר"));
    const edit = toFix.getByRole("link", { name: /עריכה/ });
    expect(toFix.getByTestId("team-note").compareDocumentPosition(edit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("a past approved experience says «הסתיימה» and offers no cancel", async () => {
    api.get.mockResolvedValue({
      data: [
        { id: "x1", title: "סדנה שעברה", event_date: PAST, city: "חיפה", status: "approved", is_active: true },
        { id: "x2", title: "סדנה שתבוא", event_date: FUTURE, city: "חיפה", status: "approved", is_active: true },
      ],
    });
    renderIntl(<ExperiencesPage />);
    await waitFor(() => screen.getByText("סדנה שעברה"));

    const past = within(rowOf("סדנה שעברה"));
    expect(past.getByText(P.manage_experiences.badge_past)).toBeInTheDocument();
    expect(menuOf("סדנה שעברה")).not.toContain(P.manage_experiences.action_cancel);

    const future = within(rowOf("סדנה שתבוא"));
    expect(future.queryByText(P.manage_experiences.badge_past)).not.toBeInTheDocument();
    expect(menuOf("סדנה שתבוא")).toContain(P.manage_experiences.action_cancel);
  });

  // MEH-2840 (audit §4.1): «מבוטלת» showed only on approved rows, so a host
  // who cancelled and then edited (→ pending) saw «ממתינה» and no sign the
  // experience was off. The cancel is the host's decision; it shows in every
  // status.
  it("a cancelled experience reads «מבוטלת» in every status, not only approved", async () => {
    api.get.mockResolvedValue({
      data: [
        { id: "c1", title: "מבוטלת ממתינה", event_date: FUTURE, city: "חיפה", status: "pending", is_active: false },
        { id: "c2", title: "מבוטלת לתיקון", event_date: FUTURE, city: "חיפה", status: "changes_requested", is_active: false },
        { id: "c3", title: "מבוטלת מאושרת", event_date: FUTURE, city: "חיפה", status: "approved", is_active: false },
        { id: "c4", title: "פעילה ממתינה", event_date: FUTURE, city: "חיפה", status: "pending", is_active: true },
        { id: "c5", title: "מבוטלת שנדחתה", event_date: FUTURE, city: "חיפה", status: "rejected", is_active: false },
      ],
    });
    renderIntl(<ExperiencesPage />);
    await waitFor(() => screen.getByText("מבוטלת ממתינה"));

    for (const title of ["מבוטלת ממתינה", "מבוטלת לתיקון", "מבוטלת מאושרת"]) {
      // Yellow says «waiting»: a cancelled row waits for nobody.
      expect(within(rowOf(title)).getByText(P.manage_experiences.badge_inactive).className, title).not.toMatch(/warning/);
    }
    // Control: an active pending row has no «מבוטלת».
    expect(within(rowOf("פעילה ממתינה")).queryByText(P.manage_experiences.badge_inactive)).not.toBeInTheDocument();
    // MEH-4467: a workshop called off while its edit is in review can be switched
    // back on. A refused one cannot, and an active one nobody joined has nothing to call off.
    for (const title of ["מבוטלת ממתינה", "מבוטלת לתיקון", "מבוטלת מאושרת"]) {
      expect(menuOf(title), title).toContain(P.manage_experiences.action_activate);
    }
    expect(menuOf("מבוטלת שנדחתה")).not.toContain(P.manage_experiences.action_activate);
    expect(menuOf("פעילה ממתינה")).not.toContain(P.manage_experiences.action_cancel);
  });
});

describe("group buys list (MEH-2430 §2)", () => {
  it("an open group buy past its deadline says «מועד ההצטרפות עבר»", async () => {
    const gb = (id, title, deadline) => ({
      id: uuidFor(id), title, product_name: "קמח", producer_id: uuidFor("p1"), status: "open", deadline,
      price_per_unit_group: "13.00", price_per_unit_regular: "18.00", commits_count: 1, min_participants: 2,
      created_at: "2026-01-01T00:00:00Z",
    });
    api.get.mockImplementation((url, opts) => {
      if (url === "/producers/me/dashboard")
        return Promise.resolve({ data: { producer: { id: "p1", status: "approved", city: "חיפה" } } });
      if (url === "/producers/me/group-buys")
        return Promise.resolve({
          data: [gb("g1", "רכש שעבר", "2020-01-01T10:00:00Z"), gb("g2", "רכש פתוח", "2099-01-01T10:00:00Z")],
        });
      return Promise.resolve({ data: [] });
    });
    renderIntl(<GroupBuysPage />);
    await waitFor(() => screen.getByText("רכש שעבר"));

    const G = he.group_buys.dashboard;
    const pastCard = screen.getByText("רכש שעבר").closest('[data-testid="manage-group-buy-card"]');
    expect(within(pastCard).getByText(G.status_deadline_passed)).toBeInTheDocument();
    expect(within(pastCard).queryByText(G.status.open)).not.toBeInTheDocument();
    const openCard = screen.getByText("רכש פתוח").closest('[data-testid="manage-group-buy-card"]');
    expect(within(openCard).getByText(G.status.open)).toBeInTheDocument();
  });

  // MEH-2437: the list is the business's own, in one call — the page used to
  // fetch the whole site's group buys once per status and filter here.
  it("reads its own list from /producers/me/group-buys, never the site-wide /group-buys", async () => {
    api.get.mockImplementation((url) => {
      if (url === "/producers/me/dashboard")
        return Promise.resolve({ data: { producer: { id: "p1", status: "approved", city: "חיפה" } } });
      if (url === "/producers/me/group-buys")
        return Promise.resolve({
          data: [{
            id: uuidFor("g9"), title: "רכש שלי", product_name: "קמח", producer_id: uuidFor("p1"), status: "funded",
            deadline: "2099-01-01T10:00:00Z", price_per_unit_group: "13.00", price_per_unit_regular: "18.00",
            commits_count: 2, min_participants: 2, created_at: "2026-01-01T00:00:00Z",
          }],
        });
      return Promise.resolve({ data: [] });
    });
    renderIntl(<GroupBuysPage />);
    await waitFor(() => screen.getByText("רכש שלי"));
    const urls = api.get.mock.calls.map(([url]) => url);
    expect(urls.filter((u) => u === "/producers/me/group-buys")).toHaveLength(1);
    expect(urls).not.toContain("/group-buys");
  });
});

describe("overview KPI strip (MEH-2430 §4, §17)", () => {
  it("no «עסק השבוע» badge and no conversion line, even when the old eligibility held", async () => {
    const w = (n) => ({ last_7d: n, last_30d: n, total: n });
    api.get.mockImplementation((url) => {
      if (url === "/producers/me/dashboard")
        return Promise.resolve({
          data: { producer: { id: "p1", name: "עסק", status: "approved", availability_state: "accepting_orders" } },
        });
      if (url === "/producers/me/analytics")
        return Promise.resolve({
          data: {
            profile_views: w(50), whatsapp_clicks: w(3), contact_clicks: w(1),
            average_rating: 4.7, total_reviews: 3,
            // The exact condition that used to show the badge.
            rank_in_city: 1, profile_strength: 95, conversion_rate: 6,
          },
        });
      return Promise.resolve({ data: null });
    });
    renderIntl(<OverviewPage />);
    await screen.findByTestId("overview-kpi-strip");

    expect(screen.queryByText(/עסק השבוע/)).not.toBeInTheDocument();
    expect(screen.queryByText(/לכל 100 מבקרות/)).not.toBeInTheDocument();
    expect(screen.getByText(P.analytics.kpi.contact_clicks)).toBeInTheDocument();
  });
});
