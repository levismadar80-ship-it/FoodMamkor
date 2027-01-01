/**
 * MEH-3404 — /admin/emails: the list of sent emails and «שליחה חוזרת».
 *
 * Cells (5-state rule, count × earlier pages): 0 rows (three wordings: no
 * emails, no match, no problems) · 1 row · a full page, then a short one.
 * Dialog: closed / open / open for an email that bounced. Real he.json.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { SWRConfig } from "swr";
import he from "../messages/he.json";
import Page from "@/app/[locale]/admin/emails/page";

const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: apiMock }));
vi.mock("@/lib/toast", () => ({ showToast: toastMock }));
vi.mock("@/lib/auth-context", () => ({
  useAuth: () => ({ user: { id: "a1", role: "admin" }, loading: false }),
}));

const M = he.admin.emails;
const PAGE = 50;
const row = (n, over = {}) => ({
  id: `id-${n}`,
  created_at: "2026-12-20T10:00:00+00:00",
  kind: "producer_approved",
  recipient: `owner${n}@farm.co.il`,
  business_name: `משק ${n}`,
  status: "delivered",
  can_resend: true,
  resent_at: null,
  ...over,
});
const many = (from, count) => Array.from({ length: count }, (_, i) => row(from + i));
const answer = (...pages) => {
  for (const items of pages) apiMock.get.mockResolvedValueOnce({ data: { items } });
};
const renderPage = () =>
  render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
        <Page />
      </NextIntlClientProvider>
    </SWRConfig>,
  );
const lastParams = () => apiMock.get.mock.lastCall[1].params;

beforeEach(() => {
  apiMock.get.mockReset();
  apiMock.post.mockReset();
  toastMock.error.mockReset();
  toastMock.success.mockReset();
});

describe("admin sent emails", () => {
  it("0 rows: says no emails were sent, no table, no button for earlier ones", async () => {
    answer([]);
    renderPage();
    expect(await screen.findByText(M.empty)).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByTestId("emails-more")).toBeNull();
  });

  it("1 row: what, to whom, the business and that it arrived", async () => {
    answer([row(1)]);
    renderPage();
    expect(await screen.findByText(M.kinds.producer_approved)).toBeTruthy();
    expect(screen.getByText("owner1@farm.co.il")).toBeTruthy();
    expect(screen.getByText("משק 1")).toBeTruthy();
    expect(screen.getByText(M.status.delivered)).toBeTruthy();
    expect(screen.queryByTestId("emails-more")).toBeNull();
  });

  it("MEH-4069: how many people stopped, zeros included, and nothing without the counts", async () => {
    const stops = [
      { kind: "review_request", sent: 12, stopped: null, spam: 0 },
      { kind: "cart_reminder", sent: 7, stopped: 2, spam: 1 },
      { kind: "campaign", sent: 0, stopped: 0, spam: 0 },
    ];
    apiMock.get.mockResolvedValueOnce({ data: { items: [], stops } });
    const { unmount } = renderPage();
    // The table stands before its numbers, so the search under it does not move.
    expect(screen.getByRole("region", { name: M.stops.title }).getAttribute("aria-busy")).toBe("true");
    await screen.findByRole("cell", { name: "12" });
    const table = within(screen.getByRole("region", { name: M.stops.title }));
    const line = (kind) =>
      within(table.getByRole("row", { name: new RegExp(M.stops.kinds[kind]) }))
        .getAllByRole("cell")
        .slice(1) // the first names the kind
        .map((cell) => cell.textContent);
    expect(line("review_request")).toEqual(["12", M.stops.not_counted, "0"]);
    expect(line("cart_reminder")).toEqual(["7", "2", "1"]);
    expect(line("campaign")).toEqual(["0", "0", "0"]);

    // A search answers without counts; the table stays, with one read each.
    apiMock.get.mockResolvedValueOnce({ data: { items: [], stops: null } });
    fireEvent.change(screen.getByLabelText(M.filter.label), { target: { value: "problem" } });
    await screen.findByText(M.empty_problem);
    expect(screen.getByRole("cell", { name: "12" })).toBeTruthy();
    expect(apiMock.get).toHaveBeenCalledTimes(2);
    unmount();

    apiMock.get.mockResolvedValueOnce({ data: { items: [], stops: null } });
    renderPage();
    expect(await screen.findByText(M.empty)).toBeTruthy();
    expect(screen.queryByRole("region", { name: M.stops.title })).toBeNull();
  });

  it("a kind with no name reads «מייל אחר», never a raw key", async () => {
    answer([row(1, { kind: "brand_new_kind" })]);
    renderPage();
    expect(await screen.findByText(M.kinds.other)).toBeTruthy();
  });

  it("a full page: earlier emails are added from the last row on", async () => {
    answer(many(1, PAGE), [row(99)]);
    renderPage();
    fireEvent.click(await screen.findByTestId("emails-more"));
    expect(await screen.findByText("owner99@farm.co.il")).toBeTruthy();
    expect(screen.getByText("owner1@farm.co.il")).toBeTruthy();
    expect(lastParams()).toMatchObject({ before: row(PAGE).created_at, before_id: `id-${PAGE}` });
    expect(screen.queryByTestId("emails-more")).toBeNull();
  });

  it("search and filter are sent to the server, each with its own empty line", async () => {
    answer([row(1)], [], []);
    renderPage();
    await screen.findByText("owner1@farm.co.il");
    fireEvent.change(screen.getByLabelText(M.filter.label), { target: { value: "problem" } });
    expect(await screen.findByText(M.empty_problem)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(M.search_label), { target: { value: " גורן " } });
    fireEvent.click(screen.getByRole("button", { name: he.admin.common.search }));
    expect(await screen.findByText(M.empty_filtered)).toBeTruthy();
    expect(lastParams()).toMatchObject({ q: "גורן", status: "problem" });
  });

  it("a failed read shows an error with a retry, not an empty list", async () => {
    apiMock.get.mockRejectedValueOnce(new Error("500"));
    renderPage();
    expect(await screen.findByTestId("admin-emails-load-error")).toBeTruthy();
    expect(screen.queryByText(M.empty)).toBeNull();
  });

  it("the resend button is only on emails that may be sent again", async () => {
    answer([row(1), row(2, { can_resend: false, kind: "password_reset" })]);
    renderPage();
    await screen.findByText("owner2@farm.co.il");
    expect(screen.getAllByTestId("email-resend")).toHaveLength(1);
  });

  it("asks first, sends once, and the row then says it was sent again", async () => {
    answer([row(1)]);
    apiMock.post.mockResolvedValue({});
    renderPage();
    fireEvent.click(await screen.findByTestId("email-resend"));
    expect(apiMock.post).not.toHaveBeenCalled();
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).queryByText(M.confirm.body_bounced)).toBeNull();
    const submit = screen.getByTestId("email-resend-submit");
    fireEvent.click(submit);
    fireEvent.click(submit);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(apiMock.post.mock.calls).toEqual([["/admin/emails/id-1/resend"]]);
    expect(toastMock.success).toHaveBeenCalledWith(M.resent_toast);
    expect(screen.getByText(/^נשלח שוב:/)).toBeTruthy();
    expect(screen.queryByTestId("email-resend")).toBeNull();
  });

  it("warns before sending again to an address that bounced", async () => {
    answer([row(1, { status: "bounced" })]);
    renderPage();
    fireEvent.click(await screen.findByTestId("email-resend"));
    expect(screen.getByText(M.confirm.body_bounced)).toBeTruthy();
  });

  it("a refused resend shows the server's reason and keeps the button", async () => {
    answer([row(1)]);
    apiMock.post.mockRejectedValue({
      response: { status: 409, data: { detail: { code: "email_log_just_resent", message: "x" } } },
    });
    renderPage();
    fireEvent.click(await screen.findByTestId("email-resend"));
    fireEvent.click(screen.getByTestId("email-resend-submit"));
    await waitFor(() =>
      expect(toastMock.error).toHaveBeenCalledWith(he.error.api.email_log_just_resent),
    );
    expect(screen.getByTestId("email-resend")).toBeTruthy();
  });

  it("while it sends, «ביטול» is off; then focus lands on the list, not on nothing", async () => {
    answer([row(1)]);
    let finish = () => {};
    apiMock.post.mockReturnValue(new Promise((resolve) => (finish = () => resolve({}))));
    renderPage();
    const opener = await screen.findByTestId("email-resend");
    opener.focus();
    fireEvent.click(opener);
    fireEvent.click(screen.getByTestId("email-resend-submit"));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: he.admin.common.cancel }).disabled).toBe(true),
    );
    finish();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(screen.getByRole("group", { name: M.tabs.sent }).matches(":focus")).toBe(true));
  });

  it("back to a search whose first page has newer emails: the earlier pages are dropped", async () => {
    answer(many(1, PAGE), [row(99)], [], many(201, PAGE));
    renderPage();
    fireEvent.click(await screen.findByTestId("emails-more"));
    await screen.findByText("owner99@farm.co.il");
    const filter = screen.getByLabelText(M.filter.label);
    fireEvent.change(filter, { target: { value: "problem" } });
    await screen.findByText(M.empty_problem);
    fireEvent.change(filter, { target: { value: "all" } });
    await screen.findByText("owner201@farm.co.il");
    expect(screen.queryByText("owner99@farm.co.il")).toBeNull();
    expect(screen.getByTestId("emails-more")).toBeTruthy();
  });
});
