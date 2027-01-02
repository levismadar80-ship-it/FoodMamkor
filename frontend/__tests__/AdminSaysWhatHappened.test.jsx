import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import AdminContentPage from "@/app/[locale]/admin/content/page";
import AdminReportsPage from "@/app/[locale]/admin/reports/page";
import AdminUsersPage from "@/app/[locale]/admin/users/page";
import AdminGroupBuysPage from "@/app/[locale]/admin/group-buys/page";
import AdminVideosPage from "@/app/[locale]/admin/videos/page";
import DraftProductsPanel from "@/components/admin/DraftProductsPanel";
import AdminOrdersOnBehalfPanel from "@/components/admin/AdminOrdersOnBehalfPanel";
import ProducerForm from "@/components/admin/ProducerForm";
import ChecklistSettings from "@/app/[locale]/admin/settings/ChecklistSettings";
import { errorMessage } from "@/lib/errors";
import { FreshSwr } from "./helpers/fresh-swr";
import { renderHe } from "./helpers/render-with-he";
import { shown } from "./helpers/shown-text";

// Found 25/12/2026 by pressing every save on the admin screens: the row changed
// or left and nothing said so, on screen or to a screen reader.

const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: apiMock }));
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("@/lib/toast", () => ({ showToast: toastMock }));
vi.mock("@/i18n/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), Link: ({ children }) => children, usePathname: () => "/" }));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: { id: "me", role: "admin", can_manage_admins: true }, loading: false }),
}));

const lists = {
  "/admin/categories": [{ id: 7, name: "גבינות", producer_count: 0 }],
  "/admin/reports": [{ producer_id: "p1", producer_name: "המאפייה", producer_status: "approved", report_count: 1, reports: [{ id: "r1", reason: "שעות לא נכונות", created_at: "2026-12-20T09:00:00Z" }] }],
  "/admin/users": [{ id: "u1", name: "נועה", email: "noa@example.com", role: "consumer", is_blocked: false, created_at: "2026-12-01T09:00:00Z" }],
  "/admin/group-buys": [{ id: "g1", title: "שמן זית", status: "funded", deadline: "2026-12-30T09:00:00Z", current_quantity: 5, min_quantity: 5, price: 40 }],
  "/admin/checklist-items": [{ id: 1, label: "תעודת עוסק", hint: null, active: true }],
};

beforeEach(() => {
  vi.clearAllMocks();
  apiMock.get.mockImplementation((url) => {
    const key = Object.keys(lists).find((k) => url.split("?")[0] === k);
    return Promise.resolve({ data: key ? lists[key] : url.includes("block-impact") ? { business_name: null, open_bookings: 0, own_orders: 0, own_repeats: 0 } : [] });
  });
  for (const verb of ["post", "put", "patch", "delete"]) apiMock[verb].mockResolvedValue({ data: {} });
});

const show = (screenUnderTest) => renderHe(<FreshSwr>{screenUnderTest}</FreshSwr>);
const expectSaid = (text) => waitFor(() => expect(toastMock.success.mock.calls.map(([said]) => said)).toContain(text));

describe("an admin action says what it did", () => {
  it("a category with no name is refused in words, and a saved one is confirmed", async () => {
    show(<AdminContentPage />);
    const add = await screen.findByRole("button", { name: "+ הוסיפי" });
    fireEvent.click(add);
    expect(await screen.findByText("כתבו שם לקטגוריה")).toHaveAttribute("role", "alert");
    expect(apiMock.post).not.toHaveBeenCalled();

    fireEvent.change(screen.getAllByLabelText("שם קטגוריה")[0], { target: { value: "ריבות" } });
    expect(screen.queryByText("כתבו שם לקטגוריה")).toBeNull();
    fireEvent.change(screen.getByLabelText("כתובת באנגלית"), { target: { value: "jams" } });
    fireEvent.click(screen.getByLabelText("לא, לא דורשת"));
    fireEvent.click(add);
    await expectSaid("הקטגוריה נוספה");
  });

  it("closing reports", async () => {
    show(<AdminReportsPage />);
    fireEvent.click(await screen.findByRole("button", { name: /התעלם/ }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: /התעלם/ }));
    await expectSaid("הדיווחים נסגרו");
  });

  it("suspending a business", async () => {
    apiMock.post.mockResolvedValue({ data: { status: "inactive" } });
    show(<AdminReportsPage />);
    fireEvent.click(await screen.findByRole("button", { name: /השהה עסק/ }));
    await expectSaid("בית העסק הושהה והדיווחים נסגרו");
  });

  it("changing a group buy's status", async () => {
    show(<AdminGroupBuysPage />);
    const row = (await screen.findByText("שמן זית")).closest("li, article, div.bg-surface");
    fireEvent.click(within(row).getByRole("button", { name: /הושלמה/ }));
    await expectSaid("הסטטוס עודכן");
  });

  it.each([
    [{ is_blocked: true }, "החשבון נחסם"],
    [{ is_blocked: true, orders_cancelled: 3 }, "החשבון נחסם, ו־3 הזמנות בוטלו"],
    [{ is_blocked: false }, "החסימה שוחררה"],
    [{ is_blocked: true, business_hidden: true }, "החשבון נחסם, ובית העסק הוסתר."],
  ])("blocking and unblocking: %o", async (answer, sentence) => {
    apiMock.post.mockResolvedValue({ data: answer });
    lists["/admin/users"][0].is_blocked = !answer.is_blocked;
    show(<AdminUsersPage />);
    fireEvent.click((await screen.findAllByRole("button", { name: answer.is_blocked ? "חסימה: נועה" : "שחרור חסימה: נועה" }))[0]);
    if (answer.is_blocked) fireEvent.click(await screen.findByRole("button", { name: "לחסום" }));
    await expectSaid(sentence);
  });
});

describe("the review checklist settings", () => {
  it("a new row takes the cursor, and the save is announced", async () => {
    apiMock.put.mockResolvedValue({ data: lists["/admin/checklist-items"] });
    show(<ChecklistSettings />);
    await screen.findByText("תעודת עוסק");
    fireEvent.click(screen.getByRole("button", { name: /הוספת סעיף/ }));
    const field = document.activeElement;
    expect(field.tagName).toBe("TEXTAREA");
    expect(field).toHaveAttribute("aria-invalid", "true");
    fireEvent.change(field, { target: { value: "צילום המטבח" } });
    fireEvent.click(screen.getByRole("button", { name: "שמירת הרשימה" }));
    expect(await screen.findByText("נשמר")).toHaveAttribute("role", "status");
  });
});

describe("a 503 the backend wrote on purpose", () => {
  const t = Object.assign((key) => key, { has: () => false });
  const refusal = (status, detail) => ({ response: { status, data: { detail } } });
  it("shows its own sentence", () => {
    expect(errorMessage(refusal(503, { code: "ai_visibility_no_keys", message: "חסר מפתח" }), t)).toBe("חסר מפתח");
  });
  it.each([[503, "Service Unavailable"], [500, { code: "x", message: "פנימי" }]])("%i %o stays the general line", (status, detail) => {
    expect(errorMessage(refusal(status, detail), t)).toBe("mapper.server");
  });
});

describe("a refused save on the business edit page puts her where the mistake is", () => {
  const product = { id: "4a0d9c1e-8c1b-4a55-9b0a-000000000001", name: "ריבת תות", price_min: "20.00", price_max: null, price_unit: "יחידה" };

  it("a new product: the cursor goes to the wrong field, and an added one is confirmed", async () => {
    apiMock.post.mockResolvedValue({ data: { ...product, id: "4a0d9c1e-8c1b-4a55-9b0a-000000000002" } });
    show(<DraftProductsPanel producerId="b1" />);
    fireEvent.click(screen.getByTestId("draft-product-add"));
    const name = screen.getByLabelText(/שם המוצר/);
    expect(name).toHaveFocus();
    expect(name).toBeInvalid();
    expect(apiMock.post).not.toHaveBeenCalled();
    fireEvent.change(name, { target: { value: "ריבת תות" } });
    fireEvent.click(screen.getByTestId("draft-product-add"));
    await expectSaid("המוצר נוסף");
  });

  it("the price of a product: a wrong price takes the cursor, a saved one is confirmed", async () => {
    apiMock.put.mockResolvedValue({ data: { ...product, price_min: "25.00" } });
    show(<DraftProductsPanel producerId="b1" initialProducts={[product]} />);
    fireEvent.click(screen.getByTestId("admin-product-price"));
    const min = document.getElementById("admin-price-min-4a0d9c1e-8c1b-4a55-9b0a-000000000001");
    fireEvent.change(min, { target: { value: "0" } });
    fireEvent.click(screen.getByTestId("admin-product-price-save"));
    expect(min).toHaveFocus();
    expect(apiMock.put).not.toHaveBeenCalled();
    fireEvent.change(min, { target: { value: "25" } });
    fireEvent.click(screen.getByTestId("admin-product-price-save"));
    await expectSaid("נשמר ✓");
  });

  it("the name of a product: an empty one takes the cursor, a saved one is confirmed", async () => {
    apiMock.patch.mockResolvedValue({ data: { ...product, name: "ריבת תאנים" } });
    show(<DraftProductsPanel producerId="b1" initialProducts={[product]} />);
    fireEvent.click(screen.getByTestId("draft-product-rename"));
    const name = document.getElementById("draft-product-rename-4a0d9c1e-8c1b-4a55-9b0a-000000000001");
    fireEvent.change(name, { target: { value: " " } });
    fireEvent.click(screen.getByTestId("draft-product-rename-save"));
    expect(name).toHaveFocus();
    expect(apiMock.patch).not.toHaveBeenCalled();
    fireEvent.change(name, { target: { value: "ריבת תאנים" } });
    fireEvent.click(screen.getByTestId("draft-product-rename-save"));
    await expectSaid("נשמר ✓");
  });

  it("orders on behalf without the owner's yes", async () => {
    apiMock.get.mockResolvedValue({ data: { enabled: false, has_business_id_number: true, windows: [{ weekday: 0, start_time: "09:00:00", end_time: "20:00:00", fulfilment: "pickup" }], priced_products: 0, unpriced_products: 0, open_products: 0 } });
    show(<AdminOrdersOnBehalfPanel producerId="b1" />);
    fireEvent.click(await screen.findByTestId("orders-on-behalf-on"));
    expect(await screen.findByRole("alert")).toHaveTextContent("יש לסמן שבעלת העסק אישרה");
    expect(screen.getByTestId("orders-on-behalf-consent")).toHaveFocus();
  });

  it("a video is not rejected without a reason, and the page says so", async () => {
    apiMock.get.mockResolvedValue({ data: [{ producer_id: "b1", producer_name: "המאפייה", pending: { provider: "instagram", id: "x", url: "https://www.instagram.com/reel/x/", plays_in_page: false }, pending_at: null, slug: null, live: null }] });
    show(<AdminVideosPage />);
    fireEvent.click(await screen.findByTestId("video-reject"));
    const reason = screen.getByLabelText(/סיבת דחייה/);
    expect(reason).toHaveFocus();
    expect(reason).toHaveAccessibleDescription(/כתבו סיבה לדחייה/);
    expect(apiMock.post).not.toHaveBeenCalled();
    fireEvent.change(reason, { target: { value: "לא של העסק" } });
    fireEvent.click(screen.getByTestId("video-reject"));
    await expectSaid("הסרטון נדחה");
  });

  it("a new business: a locked save says why beside the button", async () => {
    show(<ProducerForm />);
    const save = await screen.findByRole("button", { name: "שמירת טיוטה" });
    const place = within(screen.getByTestId("business-type-section")).getAllByRole("checkbox")[0];
    expect(save).toBeEnabled();
    expect(screen.queryByTestId("producer-save-locked")).toBeNull();
    fireEvent.click(place);
    expect(save).toBeDisabled();
    expect(screen.getByTestId("producer-save-locked")).toHaveTextContent(shown("סמנו למעלה, בחלק \"סוג העסק\""));
  });
});
