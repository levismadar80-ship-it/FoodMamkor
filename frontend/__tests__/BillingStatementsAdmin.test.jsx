// MEH-3180 stage 4: the reports that wait for an answer and the month's
// summaries, with the REAL messages.
// States: error · 0 / 1 / many reports × 0 / 1 / many summaries · each dialog.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const { server } = vi.hoisted(() => ({ server: { page: null, gets: [], posts: [], answer: null } }));
vi.mock("@/lib/api", () => ({
  default: {
    get: (url, options) => {
      server.gets.push(options.params.month);
      return server.page ? Promise.resolve({ data: server.page }) : Promise.reject(new Error("down"));
    },
    post: (url, body) => {
      server.posts.push([url, body]);
      return server.answer();
    },
  },
}));

const toastMock = vi.hoisted(() => ({ success: vi.fn() }));
vi.mock("@/lib/toast", () => ({ showToast: toastMock }));

import BillingStatementsAdmin from "../components/admin/BillingStatementsAdmin";

const words = he.admin.billing.statements;
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const REPORT = {
  id: uuid(1),
  business: "משק הדגן",
  month: "2027-03",
  kind: "product_order",
  name: null,
  counted_at: "2027-03-10T12:20:00Z",
  value_agorot: 80000,
  refunded_agorot: null,
  reason: "אף אחד לא הגיע לאסוף",
  reported_on: "2027-04-03",
};
const SENT = {
  id: uuid(2),
  business: "משק הדגן",
  month: "2027-03",
  status: "sent",
  bookings: 2,
  value_agorot: 120000,
  threshold_agorot: 100000,
  commission_agorot: 6000,
  subscription_fee_agorot: 0,
  total_agorot: 6000,
  adjustment_agorot: 0,
  can_report: true,
  report_until: "2027-04-15",
  open_reports: 1,
};
const DUE = { ...SENT, id: uuid(3), business: "מאפיית הכפר", status: "due", total_agorot: 4000, adjustment_agorot: -1000, open_reports: 0 };

const show = () =>
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <BillingStatementsAdmin months={["2027-03", "2027-02"]} />
    </NextIntlClientProvider>,
  );
const press = (name, within_ = screen) => {
  const button = within_.getByRole("button", { name });
  button.focus(); // a real press does; fireEvent does not
  fireEvent.click(button);
};

beforeEach(() => {
  server.page = { month: "2027-03", reports: [REPORT], statements: [SENT, DUE] };
  server.gets = [];
  server.posts = [];
  server.answer = () => Promise.resolve({ data: null });
});

describe("BillingStatementsAdmin", () => {
  it("a failed read is an error, never «אין דיווחים»", async () => {
    server.page = null;
    show();
    expect(await screen.findByTestId("admin-billing-statements-error")).toHaveTextContent(words.load_error);
    server.page = { month: "2027-03", reports: [], statements: [] };
    fireEvent.click(within(screen.getByTestId("admin-billing-statements-error")).getByRole("button"));
    expect(await screen.findByText(words.empty)).toBeInTheDocument();
  });

  it("a month that fails to load keeps the reports and the picker", async () => {
    show();
    await screen.findByTestId("admin-billing-report");
    server.page = null;
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "2027-02" } });
    expect(await screen.findByTestId("admin-billing-statements-error")).toBeInTheDocument();
    expect(screen.getByTestId("admin-billing-report")).toBeInTheDocument();
    expect(screen.getByRole("combobox")).toHaveValue("2027-02");
    expect(screen.queryByTestId("admin-billing-statement")).toBeNull();
  });

  it("an answer that was saved closes its dialog even when the list then fails to load", async () => {
    show();
    await screen.findByTestId("admin-billing-report");
    press(words.accept.button);
    const dialog = await screen.findByTestId("admin-billing-answer");
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "בדקנו" } });
    server.page = null;
    press(words.answer_send, within(dialog));
    expect(await screen.findByTestId("admin-billing-statements-error")).toBeInTheDocument();
    expect(screen.queryByTestId("admin-billing-answer")).toBeNull();
  });

  it("a refund says how much, and asks to take off only that", async () => {
    server.page = { ...server.page, reports: [{ ...REPORT, refunded_agorot: 20000 }] };
    show();
    expect(await screen.findByTestId("admin-billing-report")).toHaveTextContent("שהחזיר ללקוח 200 ₪");
    press(words.accept.button);
    expect(await screen.findByTestId("admin-billing-answer")).toHaveTextContent(words.accept_refund.title);
  });

  it("says what each summary waits for", async () => {
    server.page = { ...server.page, statements: [SENT, { ...SENT, id: uuid(4), open_reports: 0 }, DUE] };
    show();
    const [reported, sent, due] = await screen.findAllByTestId("admin-billing-statement");
    expect(reported).toHaveTextContent(words.status.sent_open);
    expect(sent).toHaveTextContent("15.04.2027");
    expect(due).toHaveTextContent(words.status.due);
  });

  it("says so when nothing waits and the month is empty", async () => {
    server.page = { month: "2027-03", reports: [], statements: [] };
    show();
    const section = await screen.findByTestId("admin-billing-statements");
    expect(section).toHaveTextContent(words.reports_empty);
    expect(section).toHaveTextContent(words.empty);
  });

  it("another month is read when it is picked", async () => {
    show();
    fireEvent.change(await screen.findByRole("combobox"), { target: { value: "2027-02" } });
    await waitFor(() => expect(server.gets).toEqual(["2027-03", "2027-02"]));
  });

  it("never shows one month's summaries under another month's name", async () => {
    show();
    await screen.findAllByTestId("admin-billing-statement");
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "2027-02" } });
    expect(screen.queryByTestId("admin-billing-statement")).toBeNull();
    expect(screen.getByTestId("admin-billing-report")).toBeInTheDocument();
    server.page = null;
  });

  it.each([[true, "accept"], [false, "reject"]])("answers a report (accept: %s) only with words", async (accept, key) => {
    show();
    const card = await screen.findByTestId("admin-billing-report");
    expect(card).toHaveTextContent("אף אחד לא הגיע לאסוף");
    press(words[key].button, within(card));
    const dialog = await screen.findByTestId("admin-billing-answer");
    expect(dialog).toHaveTextContent(words[key].body);
    press(words.answer_send, within(dialog));
    expect(await within(dialog).findByText(words.text_missing)).toBeInTheDocument();
    expect(server.posts).toEqual([]);
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "בדקנו" } });
    server.page = { ...server.page, reports: [] };
    press(words.answer_send, within(dialog));
    expect(await screen.findByText(words.reports_empty)).toBeInTheDocument();
    expect(screen.getByText(words.reports_title)).toHaveFocus();
    expect(toastMock.success).toHaveBeenLastCalledWith("התשובה נשלחה לבית העסק");
    expect(server.posts).toEqual([[`/admin/billing/reports/${REPORT.id}/answer`, { accept, answer: "בדקנו" }]]);
  });

  it("a summary that was not paid can be lowered, in agorot, from the total on the screen", async () => {
    const paid = { ...DUE, id: uuid(5), status: "paid" };
    server.page = { ...server.page, statements: [SENT, DUE, paid] };
    show();
    const [sent, due, done] = await screen.findAllByTestId("admin-billing-statement");
    expect(within(due).getByRole("button", { name: words.lower.button })).toBeInTheDocument();
    expect(within(done).queryByRole("button")).toBeNull();
    expect(due).toHaveTextContent("10");
    press(words.lower.button, within(sent));
    const dialog = await screen.findByTestId("admin-billing-lower");
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "טעות בסכום" } });
    for (const wrong of ["", "0", "61"]) {
      fireEvent.change(within(dialog).getByRole("spinbutton"), { target: { value: wrong } });
      press(words.lower.confirm, within(dialog));
      expect(await within(dialog).findByText(words.amount_wrong)).toBeInTheDocument();
    }
    expect(server.posts).toEqual([]);
    fireEvent.change(within(dialog).getByRole("spinbutton"), { target: { value: "12.5" } });
    server.answer = () => Promise.reject({ response: { data: { detail: "הסכום השתנה" } } });
    press(words.lower.confirm, within(dialog));
    expect(await within(dialog).findByText("הסכום השתנה")).toBeInTheDocument();
    expect(server.posts).toEqual([
      [`/admin/billing/statements/${SENT.id}/lower`, { amount_agorot: 1250, reason: "טעות בסכום", seen_total_agorot: 6000 }],
    ]);
  });
});
