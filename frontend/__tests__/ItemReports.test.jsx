// MEH-4182: a signed-in visitor reports one recipe / experience / event /
// group buy, and the admin list says what was reported.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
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
    "report.trigger": "דיווח על בית עסק",
    "report.form_heading": "דיווח על בית עסק",
    "report.trigger_recipe": "דיווח על המתכון",
    "report.trigger_group_buy": "דיווח על קבוצת הרכישה",
    "report.submit": "שלחו דיווח",
    "modals.report_info.close": "סגירה",
    "report.success_title": "תודה על הדיווח",
    "recipes.card.eyebrow": "מתכון",
    "home.whats_on.type.event": "אירוע",
    "admin.reports.item_deleted": "הפריט נמחק",
  };
  return {
    useTranslations: (scope) => Object.assign(
      (key) => flat[scope ? `${scope}.${key}` : key] ?? key,
      { rich: (key) => key },
    ),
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
    fireEvent.click(screen.getByLabelText("report.category_item_wrong"));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "מתכון מסוכן" } });
    await act(async () => { fireEvent.click(screen.getByText("שלחו דיווח")); });
    expect(apiMock.post).toHaveBeenCalledWith("/reports/recipe/rec-1", { category: "misleading", reason: "מתכון מסוכן" });
    expect(screen.getByText("תודה על הדיווח")).toBeInTheDocument();
  });

  it("asks for a reason, offers three, and sends nothing without one", () => {
    render(<ReportButton kind="recipe" itemId="rec-1" />);
    fireEvent.click(screen.getByText("דיווח על המתכון"));
    const options = screen.getAllByRole("radio");
    expect(options.map((o) => o.value)).toEqual(["misleading", "food_safety", "other"]);
    expect(options.some((o) => o.checked)).toBe(false);
    const field = screen.getByRole("textbox");
    fireEvent.change(field, { target: { value: "משהו" } });
    fireEvent.submit(field);
    expect(apiMock.post).not.toHaveBeenCalled();
    // The line stands by the choices, the focus goes there, and a choice clears it.
    expect(screen.getByRole("group")).toHaveAccessibleDescription("reason");
    expect(options[0]).toHaveFocus();
    fireEvent.click(options[2]);
    expect(screen.queryByText("reason")).toBeNull();
  });

  it("food safety says what to do; the other reasons do not", () => {
    render(<ReportButton kind="recipe" itemId="rec-1" />);
    fireEvent.click(screen.getByText("דיווח על המתכון"));
    fireEvent.click(screen.getByLabelText("report.category_other"));
    expect(screen.queryByTestId("food-safety-note")).toBeNull();
    fireEvent.click(screen.getByLabelText("report.category_food_safety"));
    expect(screen.getByTestId("food-safety-note")).toBeInTheDocument();
  });

  it("closes from the X alone: no second close under the form", () => {
    render(<ReportButton kind="recipe" itemId="rec-1" />);
    fireEvent.click(screen.getByText("דיווח על המתכון"));
    expect(screen.queryByText("סגרו")).toBeNull();
    fireEvent.click(screen.getByTestId("report-item-close"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("uses the locked term for a group buy", () => {
    render(<ReportButton kind="group_buy" itemId="gb-1" />);
    expect(screen.getByTestId("report-group_buy")).toHaveTextContent("דיווח על קבוצת הרכישה");
  });

  // MEH-4467: a second tap while the first was on its way sent the report twice,
  // and the message from a failed try stayed up beside the next one.
  it("a second submit while the first is on its way sends nothing more", async () => {
    let answer;
    apiMock.post.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    render(<ReportButton kind="recipe" itemId="rec-1" />);
    fireEvent.click(screen.getByText("דיווח על המתכון"));
    fireEvent.click(screen.getByLabelText("report.category_other"));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "תמונה לא מתאימה" } });
    // A submit event bubbles from the field to its form, past the button.
    const field = screen.getByRole("textbox");
    fireEvent.submit(field);
    fireEvent.submit(field);
    expect(apiMock.post).toHaveBeenCalledTimes(1);
    await act(async () => answer({ data: {} }));
    expect(screen.getByText("תודה על הדיווח")).toBeInTheDocument();
  });

  it("the message of a failed try goes when the next try starts", async () => {
    apiMock.post.mockRejectedValueOnce({ response: { data: { detail: "לא נשלח" } } });
    render(<ReportButton kind="recipe" itemId="rec-1" />);
    fireEvent.click(screen.getByText("דיווח על המתכון"));
    fireEvent.click(screen.getByLabelText("report.category_other"));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "תמונה לא מתאימה" } });
    // A submit event bubbles from the field to its form, past the button.
    const field = screen.getByRole("textbox");
    fireEvent.submit(field);
    expect(await screen.findByText("לא נשלח")).toBeInTheDocument();
    apiMock.post.mockImplementationOnce(() => new Promise(() => {}));
    fireEvent.submit(field);
    expect(screen.queryByText("לא נשלח")).toBeNull();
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
    await act(async () => { fireEvent.click(screen.getByText("דיווח על בית עסק")); });
    fireEvent.click(await screen.findByLabelText("report.category_misleading"));
    fireEvent.change(screen.getByLabelText(/details_label/), { target: { value: "עסק מזויף" } });
    await act(async () => { fireEvent.click(screen.getByText("שלחו דיווח")); });
    expect(apiMock.post).toHaveBeenCalledWith("/producers/p1/report", { category: "misleading", reason: "עסק מזויף", reporter_email: null });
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
    expect(await screen.findByText("תוכן פוגעני")).toBeInTheDocument();
    expect(screen.queryByTestId("report-item")).toBeNull();
  });
});
