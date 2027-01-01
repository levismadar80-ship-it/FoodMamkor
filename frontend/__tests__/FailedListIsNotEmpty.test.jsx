/**
 * A list that failed to load says so, with «נסו שוב». It never says «there is
 * nothing here». One case per screen that used to do `.catch(() => setX([]))`.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import api from "@/lib/api";
import { israelToday } from "@/lib/israel-date";
import ManageEventsPage from "@/app/[locale]/producer/dashboard/events/page";
import ManageExperiencesPage from "@/app/[locale]/producer/dashboard/experiences/page";
import ManageRecipesPage from "@/app/[locale]/producer/dashboard/recipes/page";
import ManageGroupBuysPage from "@/app/[locale]/producer/dashboard/group-buys/page";
import NewProducerPage from "@/app/[locale]/admin/producers/new/page";
import AdminContentPage from "@/app/[locale]/admin/content/page";
import AdminReportsPage from "@/app/[locale]/admin/reports/page";
import { FreshSwr } from "./helpers/fresh-swr";
import GroupBuySafetyFields from "@/components/group-buy/GroupBuySafetyFields";
import AdminRequestsPage from "@/app/[locale]/admin/requests/page";
import AdminTestimonialsPage from "@/app/[locale]/admin/testimonials/page";
import WhatsappBlockedSection from "@/components/admin/WhatsappBlockedSection";
import RescueTab from "@/components/dashboard/RescueTab";
import ProductOrganizer from "@/components/ProductOrganizer";
import RecipeForm from "@/components/RecipeForm";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
const ROUTER = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => ROUTER, useSearchParams: () => new URLSearchParams() }));
vi.mock("@/i18n/navigation", async () => ({
  useRouter: () => ROUTER,
  usePathname: () => "/",
  Link: (await vi.importActual("next/link")).default,
}));
const OWNER = { id: "u1", role: "producer", producer_status: "approved" };
const AUTH = { user: OWNER, loading: false };
vi.mock("@/lib/auth-context", () => ({ useAuth: () => AUTH, useOptionalAuth: () => AUTH }));

let failing; // the routes that answer 429
let answers; // url → data
beforeEach(() => {
  vi.clearAllMocks();
  failing = new Set();
  AUTH.user = OWNER;
  answers = {};
  api.get.mockImplementation((url) =>
    failing.has(url) ? Promise.reject({ response: { status: 429, data: {} } }) : Promise.resolve({ data: answers[url] ?? [] }),
  );
});
const show = (ui) => render(<NextIntlClientProvider locale="he" messages={he} onError={(e) => { throw e; }}><FreshSwr>{ui}</FreshSwr></NextIntlClientProvider>);
const settle = () => act(async () => { await Promise.resolve(); });
const calls = (url) => api.get.mock.calls.filter(([u]) => u === url).length;

const D = he.dashboard.producer;
const CASES = [
  ["my events", "/events/mine", () => <ManageEventsPage />, "manage-events-error", D.manage_events.empty_title],
  ["my experiences", "/experiences/mine", () => <ManageExperiencesPage />, "manage-experiences-error", D.manage_experiences.empty_title],
  ["my recipes", "/producers/me/recipes", () => <ManageRecipesPage />, "manage-recipes-error", he.recipes.dashboard.empty_title],
  ["my group buys", "/producers/me/group-buys", () => <ManageGroupBuysPage />, "manage-group-buys-error", he.group_buys.dashboard.empty_title],
  ["the recipe form's products", "/producers/me/products", () => <RecipeForm />, "recipe-products-error", he.recipes.form.no_products],
  ["the admin's messages", "/admin/requests", () => <AdminRequestsPage />, "requests-error", he.admin.requests.empty],
  ["the admin's screenshots queue", "/admin/testimonials", () => <AdminTestimonialsPage />, "testimonial-queue-error", he.admin.testimonials.empty],
];

describe("a failed list", () => {
  it.each(CASES)("%s: an error instead of «empty», and a retry that loads the real answer", async (_n, url, ui, testId, emptyText) => {
    failing.add(url);
    show(ui());
    expect(await screen.findByTestId(testId)).toBeInTheDocument();
    expect(screen.queryByText(emptyText)).toBeNull();
    failing.clear();
    fireEvent.click(screen.getByTestId(`${testId}-retry`));
    expect(await screen.findByText(emptyText)).toBeInTheDocument(); // really empty now
    expect(screen.queryByTestId(testId)).toBeNull();
    expect(calls(url)).toBe(2);
  });

  it.each([
    ["messages blocked outside production", "/admin/whatsapp/blocked", () => <WhatsappBlockedSection />, "whatsapp-blocked-error"],
  ])("%s: a section that is hidden when empty shows a failure", async (_n, url, ui, testId) => {
    failing.add(url);
    show(ui());
    expect(await screen.findByTestId(testId)).toBeInTheDocument();
    failing.clear();
    fireEvent.click(screen.getByTestId(`${testId}-retry`));
    await settle();
    expect(screen.queryByTestId(testId)).toBeNull();
    expect(calls(url)).toBe(2);
  });
});

// The reads that only one part of a form needs: the part says it, the form stays.
describe("a form whose choices failed to load", () => {
  it("a group buy's places", async () => {
    const PLACES = "/producers/me/locations";
    failing.add(PLACES);
    show(<GroupBuySafetyFields idPrefix="gb" allergens={[]} onAllergens={() => {}} locationId="" onLocation={() => {}} />);
    expect(await screen.findByTestId("gb-places-error")).toBeInTheDocument();
    failing.clear();
    answers[PLACES] = [{ id: "l1", name: "הסניף ברחוב הראשי", city: "חיפה" }];
    fireEvent.click(screen.getByTestId("gb-places-error-retry"));
    expect(await screen.findByTestId("gb-place")).toBeInTheDocument();
    expect(screen.queryByTestId("gb-places-error")).toBeNull();
  });

  describe("the admin's new business", () => {
    beforeEach(() => { AUTH.user = { ...OWNER, role: "admin" }; });

    it("no categories: says so, and the retry keeps what was typed", async () => {
      failing.add("/categories");
      show(<NewProducerPage />);
      expect(await screen.findByTestId("admin-categories-error")).toBeInTheDocument();
      const name = document.querySelector('input:not([type="hidden"]):not([type="checkbox"])');
      fireEvent.change(name, { target: { value: "מאפיית הבוקר" } });
      let answer;
      api.get.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
      fireEvent.click(screen.getByTestId("admin-categories-error-retry"));
      await settle();
      expect(name).toBeInTheDocument(); // the form is not swapped for a loader
      await act(async () => answer({ data: [{ id: 1, name: "לחמים", slug: "bread" }] }));
      expect(name).toHaveValue("מאפיית הבוקר");
      expect(screen.queryByTestId("admin-categories-error")).toBeNull();
    });
  });
});

describe("a list that has not answered yet is loading, not empty", () => {
  beforeEach(() => {
    AUTH.user = { ...OWNER, role: "admin" };
    api.get.mockImplementation(() => new Promise(() => {}));
  });

  it.each([
    ["the admin's categories", () => <AdminContentPage />, he.admin.content.categories.empty],
    ["the admin's reports", () => <AdminReportsPage />, he.admin.reports.no_reports],
    ["the admin's new business", () => <NewProducerPage />, null],
  ])("%s", async (_n, ui, emptyText) => {
    const { container } = show(ui());
    await settle();
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(emptyText && screen.queryByText(emptyText)).toBeNull();
  });
});

describe("the product organizer when the groups are not known", () => {
  const products = [{ id: "p1", name: "לחם" }, { id: "p2", name: "חלה" }];
  const GROUPS = "/producers/me/product-groups";
  const open = () => {
    show(<ProductOrganizer products={products} onProductsChange={() => {}} />);
    fireEvent.click(screen.getByTestId("product-organizer-open"));
  };

  // Every save sends the whole list and the server deletes the groups missing
  // from it, so adding a group over a failed read would delete the real ones.
  it("a failed read offers no group to add and no order to save", async () => {
    failing.add(GROUPS);
    open();
    await screen.findByTestId("product-groups-error");
    expect(screen.queryByTestId("product-group-add")).toBeNull();
    expect(screen.queryByTestId("product-order-list")).toBeNull();
    expect(screen.getByTestId("product-organizer-done")).toBeInTheDocument();
    failing.clear();
    answers[GROUPS] = [{ id: "g1", name: "מאפים" }];
    fireEvent.click(screen.getByTestId("product-groups-error-retry"));
    expect(await screen.findByDisplayValue("מאפים")).toBeInTheDocument();
  });

  it("nor while the read is still on its way", async () => {
    api.get.mockImplementation(() => new Promise(() => {}));
    open();
    expect(screen.queryByTestId("product-group-add")).toBeNull();
    expect(screen.queryByTestId("product-groups-empty")).toBeNull();
  });
});

describe("the rescue tab", () => {
  const ORDERS = "/producers/me/rescue/orders";
  const LOCATIONS = "/producers/me/locations";
  const OFFERS = "/producers/me/rescue/offers";
  const SCHEDULES = "/producers/me/rescue/schedules";
  beforeEach(() => { answers["/producers/me"] = { name: "מאפייה", status: "approved" }; });

  // MEH-4480: one screen for the day, so one message for its three lists. The
  // «nothing is out» lead is what a failed list must never be mistaken for.
  it.each([["orders", ORDERS], ["bags", OFFERS], ["weekly schedule", SCHEDULES]])(
    "a failed %s read says so, and the retry takes the error down at once",
    async (_n, url) => {
      failing.add(url);
      show(<RescueTab />);
      expect(await screen.findByTestId("rescue-load-failed")).toBeInTheDocument();
      expect(url === SCHEDULES ? null : screen.queryByTestId("rescue-lead")).toBeNull();
      failing.clear();
      fireEvent.click(screen.getByTestId("rescue-load-retry"));
      expect(screen.queryByTestId("rescue-load-failed")).toBeNull();
      expect(await screen.findByTestId("rescue-lead")).toBeInTheDocument(); // really nothing out
      expect(screen.queryByTestId("rescue-load-failed")).toBeNull();
      expect(calls(url)).toBe(2);
    },
  );

  it("an unreadable schedule answer is a failure, not «no bag tomorrow»", async () => {
    answers[SCHEDULES] = { not: "a list" };
    show(<RescueTab />);
    expect(await screen.findByTestId("rescue-load-failed")).toBeInTheDocument();
  });

  it("failed pickup points say so next to the form, and the retry loads them", async () => {
    failing.add(LOCATIONS);
    show(<RescueTab />);
    expect(await screen.findByTestId("rescue-locations-error")).toBeInTheDocument();
    failing.clear();
    fireEvent.click(screen.getByTestId("rescue-locations-error-retry"));
    expect(await screen.findByTestId("rescue-needs-address")).toBeInTheDocument(); // really none
    expect(screen.queryByTestId("rescue-locations-error")).toBeNull();
  });

  // Unknown pickup points are not «no pickup point»: publish waits for them.
  it("does not offer publish while the pickup points are unknown", async () => {
    failing.add(LOCATIONS);
    show(<RescueTab />);
    await screen.findByTestId("rescue-locations-error");
    expect(screen.getByTestId("rescue-publish-today")).toBeDisabled();
    expect(screen.getByTestId("rescue-publish-tomorrow")).toBeDisabled();
  });
});

describe("answers that come late or in a shape we cannot read", () => {
  it("the screenshots queue: the first view's late failure does not hide the second view's", async () => {
    const rejects = {};
    api.get.mockImplementation((_u, { params }) => new Promise((_ok, no) => { rejects[params.status] = no; }));
    show(<AdminTestimonialsPage />);
    fireEvent.click(screen.getByText(he.admin.testimonials.view_approved));
    await act(async () => rejects.approved(new Error("429")));
    await act(async () => rejects.pending(new Error("429")));
    expect(screen.getByTestId("testimonial-queue-error")).toBeInTheDocument();
  });

  it("the screenshots queue: a tap on the view already shown keeps the retry", async () => {
    failing.add("/admin/testimonials");
    show(<AdminTestimonialsPage />);
    await screen.findByTestId("testimonial-queue-error");
    fireEvent.click(screen.getByText(he.admin.testimonials.view_pending));
    expect(screen.getByTestId("testimonial-queue-error-retry")).toBeInTheDocument();
  });

  it("the rescue tab: a hand-over stays busy until the newest orders are on screen", async () => {
    // eslint-disable-next-line no-restricted-syntax -- the test's own date, on the clock the screen reads; nothing is hydrated here
    const order = (id, status) => ({ id, status, qty: 1, pickup_code: id, date: israelToday(), pickup_end: "2099-01-01T00:00:00Z" });
    answers["/producers/me"] = { name: "מאפייה", status: "approved" };
    answers["/producers/me/rescue/orders"] = [order("A1", "reserved"), order("B2", "reserved")];
    show(<RescueTab />);
    expect(await screen.findAllByTestId("rescue-order-hand")).toHaveLength(2);
    const plain = api.get.getMockImplementation();
    const reads = [];
    api.get.mockImplementation((u) => (u === "/producers/me/rescue/orders" ? new Promise((ok) => reads.push(ok)) : plain(u)));
    api.post.mockResolvedValue({ data: {} });
    api.put.mockResolvedValue({ data: {} });
    api.patch.mockResolvedValue({ data: {} });
    fireEvent.click(screen.getAllByTestId("rescue-order-hand")[0]);
    await settle();
    fireEvent.click(screen.getAllByTestId("rescue-order-hand")[1]);
    await settle();
    expect(reads).toHaveLength(2);
    await act(async () => reads[0]({ data: [order("A1", "handed"), order("B2", "reserved")] }));
    expect(screen.getAllByTestId("rescue-order-hand")[1]).toBeDisabled();
    await act(async () => reads[1]({ data: [order("A1", "handed"), order("B2", "handed")] }));
    expect(screen.queryByTestId("rescue-order-hand")).toBeNull();
  });

  it("the product groups: an older failed read does not replace a newer good one", async () => {
    const reads = [];
    api.get.mockImplementation(() => new Promise((ok, no) => reads.push({ ok, no })));
    const ui = (products) => (
      <NextIntlClientProvider locale="he" messages={he}><ProductOrganizer products={products} onProductsChange={() => {}} /></NextIntlClientProvider>
    );
    const { rerender } = render(ui([{ id: "p1", name: "לחם" }, { id: "p3", name: "פיתה" }]));
    fireEvent.click(screen.getByTestId("product-organizer-open"));
    rerender(ui([{ id: "p1", name: "לחם" }, { id: "p2", name: "חלה" }, { id: "p3", name: "פיתה" }]));
    await act(async () => reads[1].ok({ data: [{ id: "g1", name: "מאפים" }] }));
    await act(async () => reads[0].no(new Error("429")));
    expect(screen.queryByTestId("product-groups-error")).toBeNull();
    expect(screen.getByDisplayValue("מאפים")).toBeInTheDocument();
  });

  it("my events: a later good answer takes the error down", async () => {
    failing.add("/events/mine");
    const { rerender } = show(<ManageEventsPage />);
    await screen.findByTestId("manage-events-error");
    failing.clear();
    const before = AUTH.user;
    AUTH.user = { ...before }; // the account was refreshed
    rerender(<NextIntlClientProvider locale="he" messages={he}><ManageEventsPage /></NextIntlClientProvider>);
    await settle();
    AUTH.user = before;
    expect(screen.queryByTestId("manage-events-error")).toBeNull();
  });
});
