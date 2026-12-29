// Owner lists: what is running first, what ended or was cancelled in one closed
// section at the end (Sapir's card 23/12/2026). Matrix: 0 / 1 / many running
// x 0 / 1 / many ended x closed / open.
import { render, screen, waitFor, within, fireEvent } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import { splitOwnerEvents, splitOwnerExperiences, splitOwnerGroupBuys } from "@/lib/owner-lists";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock("@/lib/auth-context", () => {
  const useAuth = () => ({ user: USER, loading: false });
  return { useAuth, useOptionalAuth: useAuth };
});
// The page's day is fixed, so the dates below never go stale.
vi.mock("@/lib/use-israel-today", () => ({ default: () => "2026-12-23" }));
vi.mock("@/lib/toast", () => ({ showToast: { error: vi.fn(), success: vi.fn() } }));
const ROUTER = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
vi.mock("@/i18n/navigation", async () => ({
  useRouter: () => ROUTER,
  usePathname: () => "/producer/dashboard",
  Link: (await import("next/link")).default,
}));

import api from "@/lib/api";
import EventsPage from "@/app/[locale]/producer/dashboard/events/page";
import ExperiencesPage from "@/app/[locale]/producer/dashboard/experiences/page";
import GroupBuysPage from "@/app/[locale]/producer/dashboard/group-buys/page";
import { confirmAsked } from "./helpers/ask-first";

const USER = vi.hoisted(() => ({ id: "u1", role: "producer", producer_status: "approved", email_verified: true }));
const P = he.dashboard.producer;
const renderIntl = (ui) => render(<NextIntlClientProvider locale="he" messages={he} onError={() => {}}>{ui}</NextIntlClientProvider>);
const S = P.ended_section;
const label = (key, count) => S[key].replace("{count}", String(count));
const titles = (rows) => rows.map((r) => r.title);

const NOW = new Date("2026-12-23T10:00:00Z");
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const gb = (n, title, status, deadline) => ({
  id: uuid(n), title, product_name: title, producer_id: uuid(99), status, deadline,
  price_per_unit_group: "95.00", price_per_unit_regular: "120.00", commits_count: 2, min_participants: 2,
  created_at: "2026-01-01T00:00:00Z",
});
const ex = (id, title, event_date, over = {}) => ({ id, title, event_date, event_time: "18:00:00", city: "חיפה", status: "approved", is_active: true, ...over });

describe("splitOwnerGroupBuys", () => {
  it("nothing in, nothing out", () => {
    expect(splitOwnerGroupBuys([], NOW)).toEqual({ active: [], ended: [], hasPast: false, hasCancelled: false });
  });
  it("what waits for the owner, then open by nearest deadline; ended newest first", () => {
    const rows = [
      gb(1, "דבש", "cancelled", "2026-12-12T10:00:00"), gb(2, "אבוקדו", "cancelled", "2026-12-15T10:00:00"),
      gb(3, "שמן", "fulfilled", "2026-12-10T10:00:00"), gb(4, "רחוקה", "open", "2027-01-20T10:00:00"),
      gb(5, "קמח", "open", "2026-12-27T10:00:00"), gb(6, "תפוזים", "funded", "2026-12-28T10:00:00"),
      gb(7, "עבר המועד", "open", "2026-12-20T10:00:00"),
    ];
    const split = splitOwnerGroupBuys(rows, NOW);
    expect(titles(split.active)).toEqual(["עבר המועד", "תפוזים", "קמח", "רחוקה"]);
    expect(titles(split.ended)).toEqual(["אבוקדו", "דבש", "שמן"]);
    expect([split.hasPast, split.hasCancelled]).toEqual([true, true]);
    expect(rows[0].title).toBe("דבש"); // the page's own list is not reordered
  });
});

describe("splitOwnerExperiences / splitOwnerEvents", () => {
  it("nearest date first, by-arrangement last; today still runs; a cancelled one is ended", () => {
    const split = splitOwnerExperiences([
      ex("a", "בתיאום", "2026-01-01", { by_arrangement: true }), ex("b", "רחוקה", "2027-02-01"),
      ex("c", "היום", "2026-12-23"), ex("d", "אתמול", "2026-12-22"), ex("e", "ישנה", "2026-12-06"),
      ex("f", "מבוטלת", "2027-01-05", { is_active: false }), ex("g", "בבדיקה", "2026-12-25", { status: "pending" }),
    ], "2026-12-23");
    expect(titles(split.active)).toEqual(["היום", "בבדיקה", "רחוקה", "בתיאום"]);
    expect(titles(split.ended)).toEqual(["מבוטלת", "אתמול", "ישנה"]);
    expect([split.hasPast, split.hasCancelled]).toEqual([true, true]);
  });
  it("a recurring workshop and a course under way still run, though their first date passed", () => {
    const course = (id, title, ...days) => ex(id, title, days[0], { course_meetings: days.map((date) => ({ date, time: "18:00" })) });
    const split = splitOwnerExperiences([
      ex("a", "קבועה בלי תאריכים", "2026-10-01", { is_recurring: true, sessions: [] }),
      ex("b", "קבועה", "2026-10-01", { is_recurring: true, sessions: [{ date: "2026-12-29", time: "18:00" }] }),
      course("c", "קורס באמצע", "2026-12-01", "2026-12-27"),
      course("d", "קורס שנגמר", "2026-11-01", "2026-12-20"),
    ], "2026-12-23");
    expect(titles(split.active)).toEqual(["קורס באמצע", "קבועה", "קבועה בלי תאריכים"]);
    expect(titles(split.ended)).toEqual(["קורס שנגמר"]);
  });
  it("an old workshop still in review does not head the list; an old rejected one is over, one still ahead is last", () => {
    const split = splitOwnerExperiences([
      ex("a", "ישנה בבדיקה", "2026-09-01", { status: "pending" }), ex("b", "שבוע הבא", "2026-12-30"),
      ex("c", "ישנה לתיקון", "2026-08-01", { status: "changes_requested" }), ex("d", "ישנה שנדחתה", "2026-09-02", { status: "rejected" }),
      ex("e", "נדחתה, עוד לא עברה", "2026-12-28", { status: "rejected" }),
    ], "2026-12-23");
    expect(titles(split.active)).toEqual(["שבוע הבא", "ישנה לתיקון", "ישנה בבדיקה", "נדחתה, עוד לא עברה"]);
    expect(titles(split.ended)).toEqual(["ישנה שנדחתה"]);
  });
  it("two events on one day go by the hour", () => {
    const split = splitOwnerEvents([ex("a", "ערב", "2026-12-24", { event_time: "19:00:00" }), ex("b", "בוקר", "2026-12-24", { event_time: "09:00:00" })], "2026-12-23");
    expect(titles(split.active)).toEqual(["בוקר", "ערב"]);
  });
});

const rowTitles = (root) => within(root).queryAllByRole("heading", { level: 2, hidden: true }).map((h) => h.textContent);

describe.each([
  ["events", EventsPage, P.manage_events],
  ["experiences", ExperiencesPage, P.manage_experiences],
])("%s page", (_name, Page, copy) => {
  beforeEach(() => {
    vi.clearAllMocks();
    Element.prototype.scrollIntoView = vi.fn();
  });
  const show = async (data) => {
    api.get.mockResolvedValue({ data });
    const view = renderIntl(<Page />);
    await screen.findByText(data[0].title);
    return view;
  };

  it("many running + many ended: running on top, the section closed with its count", async () => {
    const { container } = await show([ex("a", "ישן", "2026-12-06"), ex("b", "רחוק", "2027-01-20"), ex("c", "אתמול", "2026-12-22"), ex("d", "מחר", "2026-12-24")]);
    expect(rowTitles(container)).toEqual(["מחר", "רחוק", "אתמול", "ישן"]);
    const section = screen.getByTestId("ended-section");
    expect(section.open).toBe(false);
    expect(within(section).getByText(label("past", 2))).toBeInTheDocument();
    expect(rowTitles(section)).toEqual(["אתמול", "ישן"]);
    expect(screen.queryByText(copy.none_active)).not.toBeInTheDocument();
  });
  it("1 running, 0 ended: no section", async () => {
    await show([ex("a", "מחר", "2026-12-24")]);
    expect(screen.queryByTestId("ended-section")).not.toBeInTheDocument();
  });
  it("0 running, 1 ended: a line says so, and the section is still closed", async () => {
    await show([ex("a", "אתמול", "2026-12-22")]);
    expect(screen.getByText(copy.none_active)).toBeInTheDocument();
    expect(screen.getByTestId("ended-section").open).toBe(false);
  });
  it("cancelling moves the row into the section, opens it and keeps the focus on the row", async () => {
    api.put.mockResolvedValue({ data: {} });
    await show([ex("a", "מחר", "2026-12-24"), ex("b", "בעוד שבוע", "2026-12-30")]);
    const row = () => screen.getAllByRole("listitem", { hidden: true }).find((li) => within(li).queryByText("מחר"));
    fireEvent.click(within(row()).getByRole("button", { name: /אפשרויות/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: copy.action_cancel }));
    confirmAsked(api.put);
    const section = await screen.findByTestId("ended-section");
    await waitFor(() => expect(section.open).toBe(true));
    expect(within(section).getByText(label("cancelled", 1))).toBeInTheDocument();
    expect(section).toContainElement(row());
    await waitFor(() => expect(row()).toHaveFocus());
  });
  it("a cancel the server refuses puts the row back among the running ones", async () => {
    api.put.mockRejectedValue({ response: { data: {} } });
    await show([ex("a", "מחר", "2026-12-24")]);
    fireEvent.click(screen.getByRole("button", { name: /אפשרויות/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: copy.action_cancel }));
    confirmAsked(api.put);
    await waitFor(() => expect(screen.queryByTestId("ended-section")).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole("listitem")).toHaveFocus());
  });
});

describe("experiences page, a course under way", () => {
  it("is on top but offers no cancel: the server would not tell its people", async () => {
    api.get.mockResolvedValue({ data: [ex("a", "קורס באמצע", "2026-12-01", { course_meetings: [{ date: "2026-12-01", time: "18:00" }, { date: "2026-12-30", time: "18:00" }] })] });
    renderIntl(<ExperiencesPage />);
    fireEvent.click(await screen.findByRole("button", { name: /אפשרויות/ }));
    expect(screen.getAllByRole("menuitem").map((el) => el.textContent)).toEqual([P.manage_experiences.action_duplicate, P.manage_experiences.action_delete]);
    expect(screen.queryByTestId("ended-section")).not.toBeInTheDocument();
  });
});

describe("group buys page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Element.prototype.scrollIntoView = vi.fn();
    window.history.replaceState(null, "", "/he/producer/dashboard/group-buys");
  });
  const show = async (data) => {
    api.get.mockImplementation((url) =>
      Promise.resolve({ data: url === "/producers/me/group-buys" ? data : url === "/producers/me/dashboard" ? { producer: { status: "approved", city: "חיפה" } } : [] }));
    const view = renderIntl(<GroupBuysPage />);
    await screen.findByText(data[0].title);
    return view;
  };
  const ROWS = [gb(1, "דבש", "cancelled", "2026-12-12T10:00:00"), gb(3, "שמן", "fulfilled", "2026-12-10T10:00:00"), gb(5, "קמח", "open", "2099-12-27T10:00:00")];

  it("the open group is first; the ended ones are short rows in the closed section", async () => {
    const { container } = await show(ROWS);
    expect(rowTitles(container)).toEqual(["קמח", "דבש", "שמן"]);
    const section = screen.getByTestId("ended-section");
    expect(section.open).toBe(false);
    expect(within(section).getByText(label("both", 2))).toBeInTheDocument();
    // Without the price, but still how many joined.
    expect(within(section).queryByText(/95/)).not.toBeInTheDocument();
    expect(within(section).getAllByText(/מתוך 2/)).toHaveLength(2);
    expect(within(section).getAllByText(he.group_buys.dashboard.view_public)).toHaveLength(2);
    // The codes of a handed-over group stay reachable.
    expect(within(section).getAllByTestId("group-buy-pickups-toggle")).toHaveLength(1);
  });
  it("?gb=<an ended group> opens the section on that card", async () => {
    window.history.replaceState(null, "", `/he/producer/dashboard/group-buys?gb=${uuid(3)}`);
    await show(ROWS);
    await waitFor(() => expect(screen.getByTestId("ended-section").open).toBe(true));
    const card = within(screen.getByTestId("ended-section")).getAllByTestId("manage-group-buy-card").find((el) => within(el).queryByText("שמן"));
    expect(card).toHaveFocus();
  });
  it("cancelling the only open group moves it down and says nothing is running", async () => {
    api.patch.mockResolvedValue({ data: { detail: "ok", status: "cancelled" } });
    await show([ROWS[2]]);
    fireEvent.click(screen.getByRole("button", { name: /אפשרויות/ }));
    fireEvent.click(screen.getByTestId("group-buy-action-cancel"));
    fireEvent.click(await screen.findByTestId("group-buy-action-confirm"));
    const section = await screen.findByTestId("ended-section");
    await waitFor(() => expect(section.open).toBe(true));
    expect(screen.getByText(he.group_buys.dashboard.none_active)).toBeInTheDocument();
    await waitFor(() => expect(within(section).getByTestId("manage-group-buy-card")).toHaveFocus());
  });
});

// MEH-4316: «איך זה נראה ללקוחות» under a workshop's date (events: ManageEventsPage.test.jsx).
it("a running workshop leads to its customer view; a cancelled or past one does not", async () => {
  api.get.mockResolvedValue({ data: [
    ex("a", "מחר", "2026-12-24"), ex("b", "בבדיקה", "2026-12-25", { status: "pending" }),
    ex("c", "מבוטלת", "2027-01-05", { is_active: false }), ex("d", "אתמול", "2026-12-22"),
  ] });
  renderIntl(<ExperiencesPage />);
  await screen.findByText("מחר");
  expect(screen.getAllByTestId("item-preview-link").map((a) => a.getAttribute("href"))).toEqual(["/experiences/a?preview=1", "/experiences/b?preview=1"]);
});
