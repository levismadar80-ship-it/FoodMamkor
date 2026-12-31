/**
 * MEH-1405 — producer "my events" manage list.
 *
 * Covers the new logic: renders GET /events/mine (incl. inactive), the
 * cancel/reactivate toggle (PUT is_active flip, optimistic), and delete
 * (our own question → DELETE → row removed). AddressSearch/forms are not
 * involved here. Mirrors the mocking style of EventExperienceAddress.test.jsx.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
// Loaded here, not inside a test: the first load took the first test's 5 seconds.
import ManageEventsPage from "@/app/[locale]/producer/dashboard/events/page";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import { confirmAsked } from "./helpers/ask-first";
// Imported here, not inside the first test: on a busy machine the first load
// took over the 5 s one test has, and its late render landed in the next test.
import ManageEventsPage from "@/app/[locale]/producer/dashboard/events/page";

vi.mock("@/lib/api", () => ({
  default: { get: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));
// Stable router ref — the real next/navigation useRouter is stable across
// renders; returning a fresh object here would re-fire the [..., router] effect
// and re-fetch, masking the optimistic list mutations under test.
const ROUTER = { push: vi.fn() };
// MEH-1639: the dashboard pages import Link/useRouter from the locale-aware
// wrapper now, so the mock has to live on @/i18n/navigation. The
// next/navigation mock below stays for useParams/useSearchParams, which
// createNavigation does not export.
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER }));
vi.mock("@/i18n/navigation", () => ({
  useRouter: () => ROUTER,
  Link: ({ href, children, ...rest }) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>{children}</a>
  ),
}));
// Stable user/auth ref — the real useAuth holds `user` in useState (stable
// across renders). A fresh object here would re-fire the [user, …] effect and
// re-fetch on every render, re-adding rows removed by the optimistic mutations.
const AUTH = { user: { id: "u1", role: "producer" }, loading: false };
vi.mock("@/lib/auth-context", () => ({ useAuth: () => AUTH }));
vi.mock("@/lib/toast", () => ({ showToast: { error: vi.fn(), success: vi.fn() } }));

const EVENTS = [
  { id: "e1", title: "אירוע פעיל", event_date: "2099-01-01", city: "תל אביב", is_active: true },
  { id: "e2", title: "אירוע מבוטל", event_date: "2099-02-01", city: "חיפה", is_active: false },
];

const L = he.dashboard.producer.manage_events;

async function renderPage() {
  return render(
    <NextIntlClientProvider locale="he" messages={he} onError={() => {}}>
      <ManageEventsPage />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  delete AUTH.user.producer_status;
  api.get.mockResolvedValue({ data: EVENTS });
  api.put.mockResolvedValue({ data: {} });
  api.delete.mockResolvedValue({ data: {} });
});

// MEH-4467: «ביטול» / «הפעלה» and «מחיקה» live in each row's ⋮.
const openMenu = (title) => fireEvent.click(screen.getByRole("button", { name: `אפשרויות עבור: ${title}` }));
const pick = (label) => fireEvent.click(screen.getByRole("menuitem", { name: label }));

describe("MEH-1405 — ManageEventsPage", () => {
  it("lists own events with active/canceled badges", async () => {
    await renderPage();
    expect(await screen.findByText("אירוע פעיל")).toBeInTheDocument();
    expect(screen.getByText("אירוע מבוטל")).toBeInTheDocument();
    expect(screen.getAllByText(L.badge_active).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(L.badge_inactive).length).toBeGreaterThanOrEqual(1);
  });

  // MEH-4316: 0 / 1 / many rows, and never on a cancelled or a past event.
  it("each running event leads to its customer view; a cancelled or past one does not", async () => {
    api.get.mockResolvedValue({ data: [...EVENTS, { ...EVENTS[0], id: "e3", title: "עוד אירוע" }, { ...EVENTS[0], id: "e4", title: "היה", event_date: "2020-01-01" }] });
    await renderPage();
    await screen.findByText("עוד אירוע");
    expect(screen.getAllByTestId("item-preview-link").map((a) => a.getAttribute("href")).sort()).toEqual(["/events/e1?preview=1", "/events/e3?preview=1"]);
    expect(screen.getByRole("link", { name: `${he.dashboard.producer.orders.preview_link}: אירוע פעיל` })).toBeInTheDocument();
  });

  it("no events: no customer view link, and the guide link is there", async () => {
    api.get.mockResolvedValue({ data: [] });
    await renderPage();
    expect(await screen.findByText(L.empty_title)).toBeInTheDocument();
    expect(screen.queryByTestId("item-preview-link")).toBeNull();
    expect(screen.getByTestId("events-guide-link")).toHaveAttribute("href", "/about/for-businesses/guides/events-workshops");
  });

  it("cancel toggle PUTs is_active:false for an active event", async () => {
    await renderPage();
    expect(await screen.findByText("אירוע פעיל")).toBeInTheDocument();
    // The active event's toggle shows the "cancel" label, inside its ⋮.
    expect(screen.queryByRole("button", { name: L.action_cancel })).toBeNull();
    openMenu("אירוע פעיל");
    pick(L.action_cancel);
    confirmAsked(api.put);
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith("/events/e1", { is_active: false }),
    );
  });

  it("delete of an event with sign-ups asks, then DELETEs and removes the row", async () => {
    api.get.mockResolvedValue({ data: EVENTS.map((event) => ({ ...event, registered_count: 3 })) });
    await renderPage();
    expect(await screen.findByText("אירוע פעיל")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: L.action_delete })).toBeNull();
    openMenu("אירוע פעיל");
    pick(L.action_delete);
    expect(await screen.findByTestId("ask-first")).toHaveTextContent("אירוע פעיל");
    confirmAsked(api.delete);
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith("/events/e1"));
    await waitFor(() => expect(screen.queryByText("אירוע פעיל")).not.toBeInTheDocument());
  });

  it("delete does nothing when the question is cancelled", async () => {
    api.get.mockResolvedValue({ data: EVENTS.map((event) => ({ ...event, registered_count: 3 })) });
    await renderPage();
    expect(await screen.findByText("אירוע פעיל")).toBeInTheDocument();
    openMenu("אירוע פעיל");
    pick(L.action_delete);
    fireEvent.click(await screen.findByTestId("ask-first-cancel"));
    expect(screen.queryByTestId("ask-first")).toBeNull();
    expect(api.delete).not.toHaveBeenCalled();
  });

  // MEH-1655 — create-CTA count per list state. Numeric assertions on purpose:
  // a presence-only check cannot detect the loading-state CTA that used to
  // render and then jump to the EmptyState CTA. Both CTAs are links named
  // create_cta (== empty_cta), so role+name counts them exactly.
  const createCtaCount = () =>
    screen.queryAllByRole("link", { name: L.create_cta }).length;

  it("loading (items === null) renders ZERO create-CTAs", async () => {
    api.get.mockReturnValue(new Promise(() => {})); // never resolves
    await renderPage();
    expect(screen.getByText(L.loading)).toBeInTheDocument();
    expect(createCtaCount()).toBe(0);
  });

  it("empty list renders EXACTLY 1 create-CTA (the EmptyState one)", async () => {
    api.get.mockResolvedValue({ data: [] });
    await renderPage();
    expect(await screen.findByText(L.empty_title)).toBeInTheDocument();
    expect(createCtaCount()).toBe(1);
  });

  it("non-empty list renders EXACTLY 1 create-CTA (the header one)", async () => {
    await renderPage();
    expect(await screen.findByText("אירוע פעיל")).toBeInTheDocument();
    expect(createCtaCount()).toBe(1);
    expect(screen.queryByText(L.empty_title)).not.toBeInTheDocument();
  });

  // MEH-3438: «שכפול» opens the create form seeded from this row.
  it("each row's ⋮ opens the create form with ?from=<id> from «שכפול»", async () => {
    await renderPage();
    expect(await screen.findByText("אירוע פעיל")).toBeInTheDocument();
    expect(screen.queryByTestId("duplicate-e1")).toBeNull();
    openMenu("אירוע פעיל");
    const item = screen.getByTestId("duplicate-e1");
    expect(item).toHaveTextContent(L.action_duplicate);
    fireEvent.click(item);
    expect(ROUTER.push).toHaveBeenCalledWith("/producer/dashboard/events/new?from=e1");
  });

  // MEH-3753: the note «האירועים יופיעו באתר אחרי שהעסק יאושר» is for a
  // business waiting to go live — a draft owner saw nothing before.
  it.each(["draft", "pending"])(
    "a %s business sees the not-live note above its events",
    async (status) => {
      AUTH.user.producer_status = status;
      await renderPage();
      expect(await screen.findByText("אירוע פעיל")).toBeInTheDocument();
      expect(screen.getByTestId("events-pending-note")).toHaveTextContent(L.pending_note);
    },
  );

  it("a draft business with 0 events still sees the note", async () => {
    AUTH.user.producer_status = "draft";
    api.get.mockResolvedValue({ data: [] });
    await renderPage();
    expect(await screen.findByText(L.empty_title)).toBeInTheDocument();
    expect(screen.getByTestId("events-pending-note")).toBeInTheDocument();
  });

  // A rejected or paused business is not waiting for an approval, so it gets
  // its own note, not the «אחרי שהעסק יאושר» one.
  it.each([
    ["rejected", "rejected_note"],
    ["inactive", "inactive_note"],
  ])("a %s business sees its own note (%s)", async (status, key) => {
    AUTH.user.producer_status = status;
    await renderPage();
    expect(await screen.findByText("אירוע פעיל")).toBeInTheDocument();
    expect(L[key]).toBeTruthy();
    expect(screen.getByTestId("events-pending-note")).toHaveTextContent(L[key].replace(/<\/?contact>/g, ""));
  });

  it("the inactive note's «contact us» is a link", async () => {
    AUTH.user.producer_status = "inactive";
    await renderPage();
    const note = await screen.findByTestId("events-pending-note");
    expect(within(note).getByRole("link")).toHaveAttribute("href", expect.stringContaining("/contact"));
  });

  it.each([["approved"], [undefined]])("no note when the status is %s", async (status) => {
    if (status) AUTH.user.producer_status = status;
    await renderPage();
    expect(await screen.findByText("אירוע פעיל")).toBeInTheDocument();
    expect(screen.queryByTestId("events-pending-note")).toBeNull();
  });
});

describe("MEH-4800 — «נרשמו מחוץ לאתר» on an event row", () => {
  const OFFLINE = he.registration.list.offline_label;
  const EV = {
    id: "e1", title: "אירוע פעיל", event_date: "2099-01-01", city: "תל אביב", is_active: true,
    registration_method: "site_form", max_participants: 10, registered_count: 4, participants_count: 2,
  };
  const show = async (over = {}) => {
    api.get.mockResolvedValue({ data: [{ ...EV, ...over }] });
    await renderPage();
    expect(await screen.findByText(EV.title)).toBeInTheDocument();
  };
  const type = (n) => {
    const field = screen.getByLabelText(OFFLINE);
    fireEvent.change(field, { target: { value: String(n) } });
    fireEvent.blur(field);
    return field;
  };

  it.each([0, 1, 6])("shows the stored number (%i)", async (n) => {
    await show({ participants_count: n });
    expect(screen.getByLabelText(OFFLINE).value).toBe(String(n));
  });

  it("saves the number alone", async () => {
    await show();
    api.put.mockResolvedValue({ data: { ...EV, participants_count: 5 } });
    type(5);
    await waitFor(() => expect(api.put).toHaveBeenCalledWith("/events/e1", { participants_count: 5 }));
  });

  it("holds the number to the places the site sign-ups leave", async () => {
    await show();
    api.put.mockResolvedValue({ data: { ...EV, participants_count: 6 } });
    type(9);
    await waitFor(() => expect(api.put).toHaveBeenCalledWith("/events/e1", { participants_count: 6 }));
  });

  it("a failed save puts the old number back and says so", async () => {
    await show();
    api.put.mockRejectedValue({ response: { data: {} } });
    const field = type(5);
    await waitFor(() => expect(field.value).toBe("2"));
    const { showToast } = await import("@/lib/toast");
    expect(showToast.error).toHaveBeenCalled();
  });

  it.each([
    ["no cap", { max_participants: null }],
    ["another sign-up method", { registration_method: "whatsapp" }],
    ["cancelled", { is_active: false }],
    ["past", { event_date: "2020-01-01" }],
  ])("no field: %s", async (_name, over) => {
    await show(over);
    expect(screen.queryByLabelText(OFFLINE)).toBeNull();
  });
});
