import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { FreshSwr } from "./helpers/fresh-swr";
import he from "../messages/he.json";
import { registerApiErrorResolver } from "@/lib/errors";
import AdminExperiencesPage from "@/app/[locale]/admin/experiences/page";
import AdminRecipesPage from "@/app/[locale]/admin/recipes/page";
import AdminReportsPage from "@/app/[locale]/admin/reports/page";

// MEH-4467: the 409 of a decision made on an old list says «הרשימה עודכנה».
// Every screen that can get it must then load its list again, and close the
// form that was open on the row.

const apiMock = vi.hoisted(() => ({ rows: [], get: vi.fn(), post: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: apiMock }));
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("@/lib/toast", () => ({ showToast: toastMock }));

vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: { id: "admin-1", role: "admin" }, loading: false }),
}));

const refusal = (code) => ({ response: { status: 409, data: { detail: { code, message: "x", params: {} } } } });
const text = he.error.api;

const SEEN = "2026-11-02T18:05:00Z";
const QUEUES = [
  ["recipes", AdminRecipesPage, he.admin.recipes, { id: "r1", title: "לחם", moderation_status: "pending", products: [], created_at: "2026-11-02T18:00:00Z", updated_at: SEEN }],
  ["experiences", AdminExperiencesPage, he.admin.experiences, { id: "e1", title: "סדנה", status: "pending", host: { name: "נועה" }, event_date: "2026-11-02T18:00:00Z", city: "חיפה", updated_at: SEEN }],
];

async function show(Page, rows) {
  apiMock.get.mockImplementation(() => Promise.resolve({ data: rows }));
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <Page />
    </NextIntlClientProvider>,
    { wrapper: FreshSwr },
  );
  await waitFor(() => expect(apiMock.get).toHaveBeenCalledTimes(1));
}

describe("a decision on an old list", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    registerApiErrorResolver((code) => text[code]);
  });
  afterEach(() => registerApiErrorResolver(undefined));

  it.each(QUEUES)("%s: the message shows, the form closes and the list loads again", async (_name, Page, copy, row) => {
    apiMock.post.mockRejectedValue(refusal("admin_item_status_changed"));
    await show(Page, [row]);

    fireEvent.click(await screen.findByRole("button", { name: copy.actions.approve }));
    await waitFor(() => expect(apiMock.get).toHaveBeenCalledTimes(2));
    expect(toastMock.error).toHaveBeenLastCalledWith(text.admin_item_status_changed);
    expect(apiMock.post.mock.calls[0][2]).toEqual({ params: { expected_status: "pending", seen_updated_at: SEEN } });

    fireEvent.click(await screen.findByRole("button", { name: copy.actions.reject }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "סיבה" } });
    fireEvent.click(screen.getByRole("button", { name: copy.modal.reject_submit }));
    await waitFor(() => expect(apiMock.get).toHaveBeenCalledTimes(3));
    expect(apiMock.post.mock.calls[1][1]).toEqual({ feedback: "סיבה", expected_status: "pending", seen_updated_at: SEEN });
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("reports: a page hidden by someone else is not put back, and the list loads again", async () => {
    apiMock.post.mockRejectedValue(refusal("admin_business_status_changed"));
    await show(AdminReportsPage, [
      { producer_id: "p1", producer_name: "מאפייה", producer_status: "approved", report_count: 1, reports: [{ id: "rep1", reason: "אחר" }] },
    ]);
    fireEvent.click(await screen.findByRole("button", { name: he.admin.reports.actions.suspend }));
    await waitFor(() => expect(apiMock.get).toHaveBeenCalledTimes(2));
    expect(apiMock.post).toHaveBeenCalledTimes(1);
    expect(toastMock.error).toHaveBeenLastCalledWith(text.admin_business_status_changed);
  });
});
