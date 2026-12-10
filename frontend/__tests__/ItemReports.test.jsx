// MEH-4182: a signed-in visitor reports one recipe / experience / event /
// group buy, and the admin list says what was reported.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react";
import ReportButton from "@/components/ReportButton";
import AdminReportsPage from "@/app/[locale]/admin/reports/page";
import { FreshSwr } from "./helpers/fresh-swr";



const auth = vi.hoisted(() => ({ user: { id: "u1" } }));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: auth.user }),
  useOptionalAuth: () => ({ user: auth.user }),
}));

const apiMock = vi.hoisted(() => ({
  groups: [],
  get: vi.fn(),
  post: vi.fn(() => Promise.resolve({ data: {} })),
}));
vi.mock("@/lib/api", () => ({ default: apiMock }));
vi.mock("@/lib/toast", () => ({ showToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

vi.mock("next-intl", () => {
  const flat = {
    "report.trigger": "דיווח על עסק",
    "report.form_heading": "דיווח על עסק",
    "report.trigger_recipe": "דיווח על המתכון",
    "report.trigger_group_buy": "דיווח על קבוצת הרכישה",
    "report.submit": "שלחו דיווח",
    "report.cancel": "ביטול",
    "report.success_title": "תודה על הדיווח",
    "recipes.card.eyebrow": "מתכון",
    "home.whats_on.type.event": "אירוע",
    "admin.reports.item_deleted": "הפריט נמחק",
  };
  return {
    useTranslations: (scope) => (key) => flat[scope ? `${scope}.${key}` : key] ?? key,
    useLocale: () => "he",
  };
});

const report = (over) => ({
  id: "r1",
  reason: "תוכן פוגעני",
  created_at: "2026-12-02T09:00:00Z",
  target_kind: "business",
  target_title: null,
  target_path: null,
  ...over,
});

beforeEach(() => {
  auth.user = { id: "u1" };
  apiMock.post.mockClear();
  apiMock.get.mockImplementation(() => Promise.resolve({ data: apiMock.groups }));
});

describe("ReportButton for one item", () => {
  it("posts to the item route under its own label", async () => {
    render(<ReportButton kind="recipe" itemId="rec-1" />);
    await act(async () => { fireEvent.click(screen.getByText("דיווח על המתכון")); });
    expect(screen.getByRole("dialog")).toHaveTextContent("דיווח על המתכון");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "מתכון מסוכן" } });
    await act(async () => { fireEvent.click(screen.getByText("שלחו דיווח")); });
    expect(apiMock.post).toHaveBeenCalledWith("/reports/recipe/rec-1", { reason: "מתכון מסוכן" });
    expect(screen.getByText("תודה על הדיווח")).toBeInTheDocument();
  });

  it("uses the locked term for a group buy", () => {
    render(<ReportButton kind="group_buy" itemId="gb-1" />);
    expect(screen.getByTestId("report-group_buy")).toHaveTextContent("דיווח על קבוצת הרכישה");
  });

  it("has no separator (it stands alone at the end of the page)", () => {
    const { container } = render(<ReportButton kind="recipe" itemId="rec-1" quiet />);
    expect(container.textContent).not.toContain("·");
  });

  it("renders nothing for a guest", () => {
    auth.user = null;
    const { container } = render(<ReportButton kind="recipe" itemId="rec-1" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("the business report still posts to the business route", async () => {
    render(<ReportButton producerId="p1" />);
    await act(async () => { fireEvent.click(screen.getByText("דיווח על עסק")); });
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "עסק מזויף" } });
    await act(async () => { fireEvent.click(screen.getByText("שלחו דיווח")); });
    expect(apiMock.post).toHaveBeenCalledWith("/producers/p1/report", { reason: "עסק מזויף" });
  });
});

describe("Admin reports list names the item", () => {
  const group = (reports) => [{
    producer_id: "p1",
    producer_name: "משק",
    producer_status: "approved",
    report_count: reports.length,
    auto_flagged: false,
    reports,
  }];

  it("shows the kind, the title and a link to the item", async () => {
    apiMock.groups = group([report({ target_kind: "recipe", target_title: "עוגת שמרים", target_path: "/meshek/recipes/rec-1" })]);
    render(<AdminReportsPage />, { wrapper: FreshSwr });
    const line = await screen.findByTestId("report-item");
    expect(line).toHaveTextContent("מתכון: עוגת שמרים");
    expect(screen.getByRole("link", { name: "עוגת שמרים" })).toHaveAttribute("href", expect.stringContaining("/meshek/recipes/rec-1"));
  });

  it("keeps the title of a deleted item, without a link", async () => {
    apiMock.groups = group([report({ target_kind: "event", target_title: "יום פתוח", target_path: null })]);
    render(<AdminReportsPage />, { wrapper: FreshSwr });
    const line = await screen.findByTestId("report-item");
    expect(line).toHaveTextContent("אירוע: יום פתוח (הפריט נמחק)");
    expect(screen.queryByRole("link", { name: "יום פתוח" })).toBeNull();
  });

  it("a business report has no item line", async () => {
    apiMock.groups = group([report()]);
    render(<AdminReportsPage />, { wrapper: FreshSwr });
    await waitFor(() => expect(screen.getByText("תוכן פוגעני")).toBeInTheDocument());
    expect(screen.queryByTestId("report-item")).toBeNull();
  });
});
