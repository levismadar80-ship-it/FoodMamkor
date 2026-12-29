// MEH-1266 (27/12/2026): anyone may report a business. Before, the link showed
// only to signed-in visitors.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "@/messages/he.json";
import api from "@/lib/api";
import ReportButton from "@/components/ReportButton";
import AdminReportsPage from "@/app/[locale]/admin/reports/page";
import { PreviewModeProvider } from "@/lib/preview-mode";
import { FreshSwr } from "./helpers/fresh-swr";

const auth = vi.hoisted(() => ({ user: /** @type {any} */ (null) }));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: auth.user }),
  useOptionalAuth: () => ({ user: auth.user }),
}));
vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn(() => Promise.resolve({ data: {} })) } }));

/** @param {any} ui */
const wrap = (ui) => (
  <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">{ui}</NextIntlClientProvider>
);
const open = async (id = "p1") => {
  render(wrap(<ReportButton producerId={id} quiet />));
  fireEvent.click(screen.getByText(he.report.trigger));
  await screen.findByRole("dialog");
};
const send = () => act(async () => { fireEvent.click(screen.getByText(he.report.submit)); });

beforeEach(() => {
  auth.user = null;
  vi.clearAllMocks();
});

describe("a guest reports a business", () => {
  it("sends the kind of problem, the words and no email", async () => {
    await open();
    fireEvent.click(screen.getByLabelText(he.report.category_food_safety));
    fireEvent.change(screen.getByLabelText(new RegExp(he.report.details_label)), { target: { value: " עוגה עם עובש " } });
    await send();
    expect(api.post).toHaveBeenCalledWith("/producers/p1/report", {
      category: "food_safety", reason: "עוגה עם עובש", reporter_email: null,
    });
    expect(screen.getByText(he.report.success_title)).toBeInTheDocument();
  });

  it("an empty form says what is missing, and sends nothing", async () => {
    await open("p2");
    await send();
    expect(screen.getByText(he.forms.missing.reason)).toBeInTheDocument();
    expect(screen.getByText(he.forms.missing.details)).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it("the Ministry of Health line shows for food safety only", async () => {
    await open("p3");
    expect(screen.queryByTestId("food-safety-note")).toBeNull();
    fireEvent.click(screen.getByLabelText(he.report.category_food_safety));
    expect(screen.getByRole("link", { name: "*5400" })).toHaveAttribute("href", "tel:*5400");
    fireEvent.click(screen.getByLabelText(he.report.category_order));
    expect(screen.queryByTestId("food-safety-note")).toBeNull();
  });

  it("a preview of a hidden page offers a guest no report", () => {
    const { container } = render(wrap(<PreviewModeProvider><ReportButton producerId="p1" quiet /></PreviewModeProvider>));
    expect(container).toBeEmptyDOMElement();
  });
});

describe("the admin queue", () => {
  const group = (/** @type {string} */ id, /** @type {any[]} */ reports) => ({
    producer_id: id, producer_name: id, producer_status: "approved", report_count: reports.length, auto_flagged: false,
    reports: reports.map((r, i) => ({ id: `${id}${i}`, reason: "x", created_at: "2026-12-27T08:00:00Z", target_kind: "business", ...r })),
  });

  it("puts food safety first, names the kind and says it came without an account", async () => {
    auth.user = { id: "admin", role: "admin" };
    api.get.mockResolvedValue({ data: [
      group("הרבה", [{ category: "order" }, { category: null }]),
      group("בטיחות", [{ category: "food_safety", guest: true }]),
    ] });
    render(wrap(<AdminReportsPage />), { wrapper: FreshSwr });
    await screen.findByText("בטיחות");
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["בטיחות", "הרבה"]);
    expect(screen.getAllByTestId("report-category").map((c) => c.textContent)).toEqual([he.report.category_food_safety, he.report.category_order]);
    expect(screen.getByText(new RegExp(he.admin.reports.from_guest))).toBeInTheDocument();
  });
});
