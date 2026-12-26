/**
 * MEH-4467 — the dashboard home opens on what waits for the owner.
 *
 * Until 23/12 a phone showed the greeting, the search and an announcement
 * first; «מה ממתין לטיפול» began 706px down (staging, 390px). Rendered with
 * the real he.json. Cells (CLAUDE.md 5-state rule):
 *   tasks 0 / 1 / many  → numbers first / the card first
 *   draft · pending · changes requested · rejected · inactive → that first
 *   availability and customer questions: closed row / open / opened by a link
 *   organizer: no search, no availability, one help row
 *
 * Shown failing: on the page as it was (search in the layout, slot before the
 * tasks, open cards) every order case and every «closed» case is red.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const st = vi.hoisted(() => ({ status: "approved", attention: {}, profile: {}, analytics: {}, producer: {}, settings: null, passkeys: false, holiday: null }));
const AUTH = vi.hoisted(() => ({ user: { id: 1, name: "נועה", role: "producer", producer_id: "p1" }, loading: false }));

vi.mock("@/lib/auth-context", () => ({ useAuth: () => AUTH }));
vi.mock("@/i18n/navigation", async () => ({
  Link: (await import("next/link")).default,
  useRouter: () => ({ push: () => {}, replace: () => {} }),
  usePathname: () => "/producer/dashboard",
}));
vi.mock("@/lib/webauthn", () => ({ passkeysSupported: () => st.passkeys }));
vi.mock("@/lib/holidays", () => ({ getUpcomingHoliday: () => st.holiday }));
vi.mock("@/components/producer/HolidayHoursRow", () => ({ default: () => (st.holiday ? <p data-testid="holiday-hours" /> : null) }));
vi.mock("@/components/producer/EmailBouncedBanner", () => ({ default: () => null }));
vi.mock("@/lib/api", () => {
  const get = (url) => {
    const { status } = st;
    if (url === "/producers/me/dashboard") {
      return Promise.resolve({ data: {
        producer: { id: "p1", name: "מאפיית רוח השדה", status, availability_state: "accepting_orders", ...st.producer },
        attention: st.attention,
        community_invite_url: status === "approved" ? "https://chat.whatsapp.com/x" : null,
      } });
    }
    if (url === "/producers/me/analytics") return Promise.resolve({ data: st.analytics });
    if (url === "/producers/me/order-settings") return Promise.reject(Object.assign(new Error("404"), { response: { status: 404 } }));
    if (url === "/producers/me") return Promise.resolve({ data: { ...st.profile, status } });
    if (url === "/auth/owner-passkey") return Promise.resolve({ data: { enabled: true, passkeys: [], proofs: ["password"] } });
    return Promise.reject(new Error(`not mocked: ${url}`));
  };
  return { default: { get: vi.fn(get), post: vi.fn(() => Promise.resolve({ data: {} })), put: vi.fn(() => Promise.resolve({ data: { dismissed_hints: [], customer_questions_missing: [] } })) } };
});

import api from "@/lib/api";
import { announceOwnerPageUpdated } from "@/lib/owner-page-updated";
import ProducerDashboardPage from "@/app/[locale]/producer/dashboard/page";

// Frozen: a new business is one created up to 30 days before «now».
const NOW = Date.parse("2026-12-23T09:00:00Z");
const DAY = 86_400_000;
// Every field lib/producer-completeness.js reads: a live, complete business.
const COMPLETE = {
  id: "p1", slug: "ruach", kind: "producer", name: "מאפיית רוח השדה", city: "חיפה",
  phone: "050-1234567", phone_verified: true, owner_email_verified: true,
  short_description: "מאפייה שכונתית", description: "מאפייה שכונתית קטנה, לחמים בתנור אבן.",
  images: [{ id: 1, url: "https://res.cloudinary.com/x/image/upload/a.jpg" }],
  categories: [{ id: 3, name: "לחמים ואפייה" }],
  products: [{ id: 1, name: "כיכר מחמצת" }],
  has_physical_location: true,
  locations: [{ id: 1, kind: "branch", is_primary: true, lat: 32.8, lng: 35, opening_hours: "ג,ה,ו 07:00-13:00" }],
  customer_questions_missing: ["payment", "storage"],
  customer_questions_asked: ["payment", "storage", "kosher"],
  created_at: new Date(NOW - 400 * DAY).toISOString(),
};
const NUMBERS = {
  profile_views: { total: 9, last_7d: 4 }, whatsapp_clicks: { total: 1, last_7d: 0 },
  contact_clicks: { total: 0, last_7d: 0 }, average_rating: 4.7, total_reviews: 3,
};
const ONE = { unreplied_reviews: 2 };
const MANY = { unreplied_reviews: 2, funded_group_buys: 1, products_no_allergens: 4 };

async function show() {
  render(<NextIntlClientProvider locale="he" messages={he}><ProducerDashboardPage /></NextIntlClientProvider>);
  await screen.findByTestId("producer-overview");
}
/** The test ids of `ids` in the order the page draws them; a missing one is left out. */
const order = (...ids) =>
  within(screen.getByTestId("producer-overview"))
    .getAllByTestId(/./)
    .map((el) => el.getAttribute("data-testid"))
    .filter((id) => ids.includes(id));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  window.localStorage.clear();
  window.history.replaceState(null, "", "/producer/dashboard");
  Element.prototype.scrollIntoView = vi.fn();
  Object.assign(st, { status: "approved", attention: {}, profile: { ...COMPLETE }, analytics: NUMBERS, producer: {}, passkeys: false, holiday: null });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("a live business: the order (MEH-4467)", () => {
  const TOP = ["owner-attention", "dashboard-search", "overview-kpi-strip", "whats-new-card", "availability-card", "customer-questions-card", "dashboard-more-list"];

  it("a counter in the thousands is written with its separator, 12,345", async () => {
    const small = NUMBERS.profile_views;
    NUMBERS.profile_views = { total: 12345, last_7d: 12345 };
    await show();
    NUMBERS.profile_views = small;
    expect(screen.getByTestId("overview-kpi-strip")).toHaveTextContent("12,345");
  });

  it("no task: the numbers first, then the search", async () => {
    await show();
    expect(order(...TOP)).toEqual(["overview-kpi-strip", "dashboard-search", "whats-new-card", "availability-card", "customer-questions-card", "dashboard-more-list"]);
  });

  it.each([["one", ONE, 1], ["many", MANY, 3]])("%s: what waits is first, before the search and the numbers", async (_n, attention, rows) => {
    st.attention = attention;
    await show();
    expect(order(...TOP)).toEqual(TOP);
    expect(within(screen.getByTestId("owner-attention")).getAllByRole("listitem")).toHaveLength(rows);
  });

  it("a task she already hid does not count: the numbers first", async () => {
    st.attention = { products_no_allergens: 4 };
    st.profile = { ...COMPLETE, dismissed_hints: ["attention:allergens:4"] };
    await show();
    expect(order("owner-attention", "dashboard-search", "overview-kpi-strip")).toEqual(["overview-kpi-strip", "dashboard-search"]);
  });

  it("the last task done while she types a search: the numbers move up, the words stay", async () => {
    st.attention = ONE;
    await show();
    const box = screen.getByRole("searchbox");
    fireEvent.change(box, { target: { value: "שעות" } });
    st.attention = {};
    await waitFor(() => {
      act(() => announceOwnerPageUpdated());
      expect(order("dashboard-search", "overview-kpi-strip")).toEqual(["overview-kpi-strip", "dashboard-search"]);
    });
    expect(screen.getByRole("searchbox")).toBe(box);
    expect(box).toHaveValue("שעות");
  });

  it("the greeting is the page's one h1, with the business's name under it", async () => {
    await show();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    const name = screen.getByText("מאפיית רוח השדה");
    expect(screen.getByRole("heading", { level: 1 }).compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("a new live business: one line and «שיתוף העמוד», after the numbers; «סגירה» removes it", async () => {
    st.attention = ONE;
    st.profile = { ...COMPLETE, created_at: new Date(NOW).toISOString() };
    await show();
    expect(order("owner-attention", "overview-kpi-strip", "owner-welcome", "availability-card"))
      .toEqual(["owner-attention", "overview-kpi-strip", "owner-welcome", "availability-card"]);
    const card = screen.getByTestId("owner-welcome");
    expect(within(card).getByTestId("owner-welcome-share")).toHaveAttribute("href", "/producer/dashboard/share");
    expect(within(card).queryByTestId("owner-welcome-stages")).toBeNull();
    fireEvent.click(within(card).getByTestId("owner-welcome-close"));
    expect(screen.queryByTestId("owner-welcome")).toBeNull();
  });

  it.each([["draft"], ["pending"]])("the offer to sign in without a password: not for a business that is %s", async (status) => {
    Object.assign(st, { status, passkeys: true });
    await show();
    expect(screen.queryByTestId("passkey-offer")).toBeNull();
  });

  it("the offer to sign in without a password: after what waits, before the search", async () => {
    Object.assign(st, { attention: ONE, passkeys: true });
    await show();
    expect(order("owner-attention", "passkey-offer", "dashboard-search")).toEqual(["owner-attention", "passkey-offer", "dashboard-search"]);
  });

  it("the offer waits for the next visit when the welcome was up in this one", async () => {
    Object.assign(st, { passkeys: true, profile: { ...COMPLETE, created_at: new Date(NOW).toISOString() } });
    await show();
    expect(screen.queryByTestId("passkey-offer")).toBeNull();
    fireEvent.click(screen.getByTestId("owner-welcome-close"));
    expect(screen.queryByTestId("owner-welcome")).toBeNull();
    expect(screen.queryByTestId("passkey-offer")).toBeNull();
  });

  it("a live page with details missing: the checklist comes before the availability row", async () => {
    st.profile = { ...COMPLETE, images: [] };
    await show();
    expect(order("overview-kpi-strip", "profile-completeness-card", "availability-card"))
      .toEqual(["overview-kpi-strip", "profile-completeness-card", "availability-card"]);
  });

  it("community, «מה חדש» and help are rows of one list, help last", async () => {
    await show();
    const list = screen.getByTestId("dashboard-more-list");
    const rows = within(list).getAllByTestId(/-row$/);
    expect(rows.map((el) => el.getAttribute("data-testid"))).toEqual(["community-row", "whats-new-row", "dashboard-help-row"]);
  });
});

describe("a page that is not live, or needs a fix, opens on that (MEH-4467)", () => {
  const ALL = ["owner-welcome", "changes-requested-banner", "status-pending-banner", "status-rejected-banner", "status-inactive-banner", "owner-attention", "dashboard-search"];
  const NEW = { ...COMPLETE, images: [], created_at: new Date(NOW).toISOString() };

  // Nobody sees the shop yet: a holiday tip and holiday hours are for a live one.
  it.each([["approved", true], ["draft", false], ["pending", false]])("a holiday is near, %s: the tip shows %s", async (status, shown) => {
    Object.assign(st, { status, holiday: { key: "chanuka", icon: "Flame" } });
    await show();
    expect(Boolean(screen.queryByText(he.holidays.chanuka.dashboard_hint))).toBe(shown);
    expect(Boolean(screen.queryByTestId("holiday-hours"))).toBe(shown);
  });

  it.each([
    ["draft", {}, "owner-welcome"],
    ["pending", {}, "owner-welcome"],
    ["rejected", { created_at: COMPLETE.created_at }, "status-rejected-banner"],
    ["inactive", { created_at: COMPLETE.created_at }, "status-inactive-banner"],
  ])("%s: %s", async (status, over, first) => {
    Object.assign(st, { status, attention: ONE, profile: { ...NEW, ...over } });
    await show();
    expect(order(...ALL)).toEqual([first, "owner-attention", "dashboard-search"]);
  });

  it("changes requested: that card is first and the welcome is gone", async () => {
    Object.assign(st, { status: "pending", attention: ONE, profile: { ...NEW, requested_changes: "חסרה תמונה" } });
    await show();
    const first = screen.getByText("חסרה תמונה", { exact: false });
    expect(screen.queryByTestId("owner-welcome")).toBeNull();
    expect(first.compareDocumentPosition(screen.getByTestId("owner-attention")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("a page that stopped: one card says what to do (MEH-4467)", () => {
  const STOPPED = [
    ["changes requested", { status: "pending" }, { requested_changes: "חסרה תמונה" }, "changes-requested-banner"],
    ["rejected", { status: "rejected" }, {}, "status-rejected-banner"],
    ["inactive", { status: "inactive" }, {}, "status-inactive-banner"],
  ];
  const NEW = { ...COMPLETE, created_at: new Date(NOW).toISOString() };

  it.each(STOPPED)("%s, new and complete: the card, no welcome and no checklist with nothing to do", async (_n, state, over, card) => {
    Object.assign(st, state, { profile: { ...NEW, ...over } });
    await show();
    expect(screen.getByTestId(card)).toBeInTheDocument();
    expect(order("owner-welcome", "profile-completeness-card")).toEqual([]);
  });

  it.each(STOPPED.slice(0, 2))("%s, a detail missing: the checklist stays under the card, its button not filled", async (_n, state, over, card) => {
    Object.assign(st, state, { profile: { ...NEW, images: [], ...over } });
    await show();
    expect(order("owner-welcome", "profile-completeness-card", card)).toEqual([card, "profile-completeness-card"]);
    expect(screen.getByTestId(/^completeness-open-cta-/).className).not.toContain("bg-action-primary");
  });

  it("paused by the team, a detail missing: no checklist, since only talking to us brings the shop back", async () => {
    Object.assign(st, { status: "inactive", profile: { ...NEW, images: [] } });
    await show();
    expect(order("status-inactive-banner", "profile-completeness-card")).toEqual(["status-inactive-banner"]);
  });

  it.each([
    ["no product", { products: [] }],
    ["Instagram only, the WhatsApp number not verified", { phone: null, instagram: "ruach", phone_verified: false }],
  ])("rejected, %s: the checklist stays, since sending again would be refused", async (_n, over) => {
    Object.assign(st, { status: "rejected", profile: { ...COMPLETE, ...over } });
    await show();
    expect(screen.getByTestId("profile-completeness-card")).toBeInTheDocument();
  });

  it("no checklist on the screen: the questions card brings back every hidden tip", async () => {
    const hidden = ["checklist:owner_photo", "question:kosher"];
    Object.assign(st, { status: "inactive", profile: { ...COMPLETE, dismissed_hints: hidden } });
    api.put.mockClear();
    await show();
    fireEvent.click(within(screen.getByTestId("customer-questions-card")).getByTestId("dismissed-hints-restore"));
    await waitFor(() => expect(api.put.mock.calls.map(([, body]) => body.key)).toEqual(hidden));
  });

  it("ending the break keeps the availability card where it is, open", async () => {
    Object.assign(st, { attention: ONE, producer: { availability_state: "on_vacation", vacation_until: "2026-12-30" } });
    await show();
    const card = screen.getByTestId("availability-card");
    card.open = true;
    fireEvent.click(within(card).getByRole("button", { name: he.dashboard.producer.availability.resume }));
    await waitFor(() => expect(within(screen.getByTestId("availability-card")).getByTestId("availability-status")).toHaveTextContent("פתוח להזמנות"));
    expect(screen.getByTestId("availability-card")).toBe(card);
    expect(card.open).toBe(true);
    expect(order("availability-card", "owner-attention")).toEqual(["availability-card", "owner-attention"]);
  });

  it("not live yet: the customer questions are one closed row", async () => {
    Object.assign(st, { status: "pending", profile: NEW });
    await show();
    expect(screen.getByTestId("customer-questions-card").open).toBe(false);
  });

  it("a draft has no customer questions yet", async () => {
    Object.assign(st, { status: "draft", profile: NEW });
    await show();
    expect(screen.queryByTestId("customer-questions-card")).toBeNull();
  });

  it("on a break: the availability card comes before the tasks", async () => {
    Object.assign(st, { attention: ONE, producer: { availability_state: "on_vacation", vacation_until: "2026-12-30" } });
    await show();
    expect(order("availability-card", "owner-attention")).toEqual(["availability-card", "owner-attention"]);
  });
});

describe("availability and customer questions: one row until opened (MEH-4467)", () => {
  // toBeVisible knows <details>: while it is closed only the row passes.
  it("closed: the status, and the questions' title with «X מתוך Y»", async () => {
    await show();
    const availability = screen.getByTestId("availability-card");
    expect(availability.open).toBe(false);
    const status = within(availability).getByTestId("availability-status");
    expect(status).toBeVisible();
    expect(status).toHaveTextContent("פתוח להזמנות");
    const questions = screen.getByTestId("customer-questions-card");
    expect(questions.open).toBe(false);
    expect(within(questions).getByRole("heading", { level: 2, name: he.dashboard.producer.questions.title })).toBeVisible();
    const progress = within(questions).getByTestId("customer-questions-progress");
    expect(progress).toBeVisible();
    expect(progress).toHaveTextContent("1 מתוך 3");
    // The title is said once: the row, not again inside.
    expect(within(questions).getAllByText(he.dashboard.producer.questions.title)).toHaveLength(1);
  });

  it("closed while on a pause: the row says so, with the return date", async () => {
    st.producer = { availability_state: "on_vacation", vacation_until: "2027-01-05" };
    await show();
    const card = screen.getByTestId("availability-card");
    expect(card.open).toBe(false);
    const status = within(card).getByTestId("availability-status");
    expect(status).toBeVisible();
    expect(status).toHaveTextContent("בהפסקה");
    expect(status).toHaveTextContent(/2027/);
  });

  it("closed before the opening day: «נפתח ב…», as on the public page, not «פתוח להזמנות»", async () => {
    st.producer = { opening_date: "2027-01-05" };
    await show();
    const status = within(screen.getByTestId("availability-card")).getByTestId("availability-status");
    expect(status).toBeVisible();
    expect(status).toHaveTextContent(/^נפתח ב־.*2027/);
  });

  it("closed while Google shows another phone: said above the row, once", async () => {
    st.profile = { ...COMPLETE, google_place_id: "ChIJabc" };
    window.localStorage.setItem("mehamakor:google-check:ChIJabc", JSON.stringify({ day: "2026-12-23", verdicts: { name: "same", phone: "different", website: "same" } }));
    await show();
    expect(screen.getByTestId("customer-questions-card").open).toBe(false);
    expect(screen.getByTestId("google-details")).toBeVisible();
    expect(screen.getByTestId("google-details")).toHaveAttribute("data-state", "different");
  });

  it.each([
    ["availability", "availability-card", "customer-questions-card"],
    ["availability-heading", "availability-card", "customer-questions-card"],
    ["customer-questions", "customer-questions-card", "availability-card"],
  ])("a link to #%s opens %s and brings it into view", async (hash, target, other) => {
    window.history.replaceState(null, "", `/producer/dashboard#${hash}`);
    await show();
    await waitFor(() => expect(screen.getByTestId(target).open).toBe(true));
    expect(screen.getByTestId(other).open).toBe(false);
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
  });

  it("a link tapped while the home is open works too; another address opens nothing", async () => {
    await show();
    const card = screen.getByTestId("availability-card");
    const go = (hash) => act(() => {
      window.history.replaceState(null, "", hash);
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    go("#other");
    expect(card.open).toBe(false);
    // Retried: the listener attaches in an effect, after findBy has answered.
    await waitFor(() => {
      go("#availability");
      expect(card.open).toBe(true);
    });
  });
});

describe("an organizer (MEH-4467)", () => {
  it("no search, no availability, no questions; the list holds help alone", async () => {
    st.profile = { ...COMPLETE, kind: "organizer" };
    await show();
    expect(order("dashboard-search", "availability-card", "customer-questions-card")).toEqual([]);
    expect(within(screen.getByTestId("dashboard-more-list")).getAllByTestId(/-row$/)).toHaveLength(1);
  });
});
