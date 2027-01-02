/**
 * An admin screen whose data did not load says so and offers «נסו שוב»
 * (docs/DESIGN.md «A load error offers «נסו שוב»»). Four queues used to show a
 * passing toast and then «no requests waiting»: a failed read looked like an
 * empty queue (the MEH-2096 class). LoadRetryGuard.test.js finds a screen with
 * no retry; this file taps it.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const { api } = vi.hoisted(() => ({ api: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));
vi.mock("@/lib/api", () => ({ default: api }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/components/admin/WhatsappBlockedSection", () => ({ default: () => null }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ children }) => <span>{children}</span>,
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => "/admin",
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useParams: () => ({ id: "p1" }),
  usePathname: () => "/admin",
  useSearchParams: () => new URLSearchParams(),
}));
const adminAuth = { user: { role: "admin" }, loading: false };
vi.mock("@/lib/auth-context", () => ({ useAuth: () => adminAuth }));

import NameChangeRequests from "@/app/[locale]/admin/name-change-requests/page";
import CategoryRequests from "@/app/[locale]/admin/category-requests/page";
import WhatsappFailures from "@/app/[locale]/admin/whatsapp-failures/page";
import AuditLog from "@/app/[locale]/admin/audit-log/page";
import Billing from "@/app/[locale]/admin/billing/page";
import AiVisibility from "@/app/[locale]/admin/ai-visibility/page";
import AdminHome from "@/app/[locale]/admin/page";
import AdminSettings from "@/app/[locale]/admin/settings/page";
import AdminAnalytics from "@/app/[locale]/admin/analytics/page";
import EditProducer from "@/app/[locale]/admin/producers/[id]/edit/page";
import { AdminDashboardProvider } from "@/app/[locale]/admin/dashboard-data";
import AdminLicenceExpiry from "@/components/admin/AdminLicenceExpiry";
import AdminRescueMetrics from "@/components/admin/AdminRescueMetrics";
import AdminOrdersOnBehalfPanel from "@/components/admin/AdminOrdersOnBehalfPanel";
import AdminLiquidity from "@/components/admin/AdminLiquidity";

const A = he.admin;
const show = (ui) =>
  render(<NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem" onError={() => {}}>{ui}</NextIntlClientProvider>);

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
});

/** The queues whose empty line must not follow a failed read. */
const QUEUES = [
  ["name changes", () => <NameChangeRequests />, "name-change-load-error", A.name_change_requests.empty, []],
  ["categories", () => <CategoryRequests />, "category-requests-load-error", A.category_requests.empty, []],
  ["WhatsApp failures", () => <WhatsappFailures />, "whatsapp-failures-load-error", A.whatsapp_failures.empty, []],
  ["the action log", () => <AuditLog />, "audit-log-load-error", A.audit_log.empty, { items: [] }],
];

describe.each(QUEUES)("%s", (_name, ui, id, empty, answer) => {
  it("a failed read is a failure, and the retry reads again", async () => {
    api.get.mockRejectedValueOnce(new Error("down"));
    show(ui());
    await screen.findByTestId(id);
    expect(screen.queryByText(empty)).toBeNull();

    api.get.mockResolvedValueOnce({ data: answer });
    fireEvent.click(screen.getByTestId(`${id}-retry`));
    expect(await screen.findByText(empty)).toBeInTheDocument();
    expect(screen.queryByTestId(id)).toBeNull();
  });

  it("a retry that fails too leaves the failure on screen", async () => {
    api.get.mockRejectedValue(new Error("down"));
    show(ui());
    fireEvent.click(await screen.findByTestId(`${id}-retry`));
    await screen.findByTestId(id);
    expect(api.get).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(empty)).toBeNull();
  });
});

/** The rest: the button sends the same request again. */
const SCREENS = [
  ["billing", () => <Billing />, "admin-billing-error"],
  ["AI visibility", () => <AiVisibility />, "ai-visibility-load-error"],
  ["the admin home", () => <AdminDashboardProvider><AdminHome /></AdminDashboardProvider>, "admin-home-load-error"],
  ["licences about to lapse", () => <AdminLicenceExpiry />, "admin-home-licences-error"],
  ["rescue bag numbers", () => <AdminRescueMetrics />, "admin-rescue-metrics-error"],
  ["orders on behalf", () => <AdminOrdersOnBehalfPanel producerId="p1" />, "orders-on-behalf-load-error"],
];

it.each(SCREENS)("%s: «נסו שוב» asks the same address again", async (_name, ui, id) => {
  api.get.mockRejectedValue(new Error("down"));
  show(ui());
  await screen.findByTestId(id);
  expect(api.get).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByTestId(`${id}-retry`));
  await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
  expect(api.get.mock.calls[1]).toEqual(api.get.mock.calls[0]);
  expect(await screen.findByTestId(id)).toBeInTheDocument();
});

it("the demand card asks its page again", () => {
  const onRetry = vi.fn();
  show(<AdminLiquidity data={null} onRetry={onRetry} />);
  fireEvent.click(screen.getByTestId("admin-liquidity-load-error-retry"));
  expect(onRetry).toHaveBeenCalledTimes(1);
});

/**
 * A page whose data did not load still says which page it is: with no h1 a
 * screen reader lands on a page with no name (MEH-4467).
 */
const TITLED = [
  ["the admin home", () => <AdminDashboardProvider><AdminHome /></AdminDashboardProvider>, "admin-home-load-error", A.dashboard.title],
  ["settings", () => <AdminSettings />, "admin-settings-load-error", A.settings.title],
  ["analytics", () => <AdminAnalytics />, "admin-analytics-load-error", A.analytics.title],
  ["billing", () => <Billing />, "admin-billing-error", A.billing.title],
  ["the edit page", () => <EditProducer />, "admin-producer-edit-load-error", A.producers.list.title],
];

it.each(TITLED)("%s keeps its title when the read fails", async (_name, ui, id, title) => {
  api.get.mockRejectedValue(new Error("down"));
  show(ui());
  await screen.findByTestId(id);
  expect(screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)).toEqual([title]);
});

it("the edit page of a business that is gone says so in its title, with a way back", async () => {
  api.get.mockImplementation((url) => Promise.resolve({ data: url === "/admin/producers/p1" ? null : [] }));
  show(<EditProducer />);
  expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent(A.producers.edit.not_found);
  expect(screen.getByText(A.producers.list.back)).toBeInTheDocument();
});
