import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import he from "../messages/he.json";
import AdminHomePage from "@/app/[locale]/admin/page";
import { AdminDashboardProvider } from "@/app/[locale]/admin/dashboard-data";
import { FreshSwr } from "./helpers/fresh-swr";
import { HeIntl } from "./helpers/render-with-he";

// MEH-2399: the home reads the layout's shared /admin/dashboard fetch, so it
// renders under the same provider the layout mounts.
const AdminHome = () => (
  <AdminDashboardProvider>
    <AdminHomePage />
  </AdminDashboardProvider>
);

// MEH-2359: /admin is «מה מחכה לטיפול»: one card with «להתחיל» and one row for
// each kind that waits (Sapir 30/12/2026), read from GET /admin/approvals. The
// rows of requests and of WhatsApp are not decisions: their counts are from the dashboard.
const item = (kind, n, name, rest) => ({
  key: `${kind}:${n}`, kind, id: `00000000-0000-4000-8000-00000000000${n}`,
  business: name ? { id: `00000000-0000-4000-8000-00000000001${n}`, name, slug: null, status: "approved", city: null } : null,
  why: kind, ...rest,
});
const NAME = item("name", 1, "חוות האגס", { name: { current: "חוות האגס", requested: "האגס" } });
const PRAISE = [item("praise", 2, "מאפיית הכפר"), item("praise", 3, "דבש הגליל")];
const CATEGORY = item("category", 4, null, { category: { requested: "כמהין", request_ids: ["00000000-0000-4000-8000-000000000044"] } });

const NONE = { undelivered_whatsapp_7d: 0, requests_awaiting_answer: 0, whatsapp_awaiting_answer: 0 };
const state = vi.hoisted(() => ({ items: [], stats: {}, approvals: null }));
const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: apiMock }));
vi.mock("@/lib/auth-context", () => ({ useAuth: () => ({ user: { id: "a1", role: "admin" }, loading: false }) }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, prefetch: _p, ...rest }) => <a href={href} {...rest}>{children}</a>,
  usePathname: () => "/admin",
}));

const T = he.admin.approvals;
const open = () => render(<HeIntl><AdminHome /></HeIntl>, { wrapper: FreshSwr });
const rows = () => screen.queryAllByRole("listitem").map((li) => [li.querySelector("a").getAttribute("href"), li.textContent]);

describe("AdminHome — «מה מחכה לטיפול» (MEH-2359)", () => {
  beforeEach(() => {
    state.items = [];
    state.stats = NONE;
    state.approvals = null;
    apiMock.get.mockImplementation((url) => {
      if (url === "/admin/dashboard") return Promise.resolve({ data: { stats: state.stats, pending_producers: null } });
      if (url === "/admin/approvals") return state.approvals?.() ?? Promise.resolve({ data: { total: state.items.length, items: state.items } });
      return Promise.resolve({ data: [] });
    });
  });

  it("many: the count, the most urgent one, one button, and a row for each kind that waits", async () => {
    state.items = [NAME, ...PRAISE];
    open();
    expect(await screen.findByRole("heading", { name: "3 דברים מחכים לך" })).toBeInTheDocument();
    expect(screen.getByText("הכי דחוף: שינוי שם העסק, חוות האגס")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: T.start.button })).toHaveAttribute("href", "/admin/approvals");
    expect(rows()).toEqual([
      ["/admin/approvals?kind=name", `${he.admin.layout.nav.name_change_requests}1`],
      ["/admin/approvals?kind=praise", `${he.admin.layout.nav.testimonials}2`],
    ]);
  });

  it("one, with no business behind it: the category's name stands for it", async () => {
    state.items = [CATEGORY];
    open();
    expect(await screen.findByRole("heading", { name: "דבר אחד מחכה לך" })).toBeInTheDocument();
    expect(screen.getByText("הכי דחוף: בקשת קטגוריה, כמהין")).toBeInTheDocument();
  });

  it("nothing: one line says so, no button, no list, no yellow", async () => {
    open();
    expect(await screen.findByText(T.empty_title)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: T.start.button })).toBeNull();
    expect(screen.queryByTestId("admin-home-queues")).toBeNull();
    expect(document.querySelector(".bg-warning-200")).toBeNull();
  });

  it("WhatsApp messages that did not arrive have a row even when nothing waits", async () => {
    state.stats = { ...NONE, undelivered_whatsapp_7d: 5 };
    open();
    await screen.findByText(T.empty_title);
    expect(rows()).toEqual([["/admin/whatsapp-failures", `${he.admin.layout.nav.whatsapp_failures}5`]]);
  });

  it("what people wrote to us, from the form and in WhatsApp, has one row with both", async () => {
    state.stats = { ...NONE, requests_awaiting_answer: 2, whatsapp_awaiting_answer: 1 };
    open();
    await screen.findByText(T.empty_title);
    expect(rows()).toEqual([["/admin/requests", `${he.admin.layout.nav.requests}3`]]);
  });

  it("a list that could not be read is an error with «נסו שוב», never empty (MEH-2096)", async () => {
    state.approvals = () => Promise.reject({ response: { status: 500 } });
    open();
    expect(await screen.findByTestId("admin-home-pending-unknown")).toBeInTheDocument();
    expect(screen.queryByText(T.empty_title)).toBeNull();
    expect(screen.queryByTestId("admin-home-pending")).toBeNull();
  });

  it("what stands under the panels waits for them, so it is never pushed down (MEH-4467)", async () => {
    let answer = null;
    state.approvals = () => new Promise((resolve) => { answer = resolve; });
    open();
    await vi.waitFor(() => expect(answer).not.toBeNull());
    expect(screen.queryByText(he.admin.dashboard.analytics_link)).toBeNull();
    answer({ data: { total: 1, items: [NAME] } });
    expect(await screen.findByText(he.admin.dashboard.analytics_link)).toBeInTheDocument();
    expect(screen.getByTestId("admin-home-pending")).toBeInTheDocument();
  });

  it("a missing WhatsApp count is unknown, not zero (MEH-2096)", async () => {
    state.stats = {};
    state.items = [NAME];
    open();
    expect(await screen.findByTestId("admin-home-queues-unknown")).toHaveTextContent(he.admin.common.error_loading);
    expect(rows()).toHaveLength(1);
  });

  it("has no stat cards or charts; analytics is a link", async () => {
    open();
    await screen.findByText(T.empty_title);
    expect(document.querySelector("svg polyline")).toBeNull();
    expect(screen.getByText(he.admin.dashboard.analytics_link)).toHaveAttribute("href", "/admin/analytics");
  });
});
