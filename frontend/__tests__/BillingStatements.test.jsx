// MEH-3180 stage 4: the monthly summaries, with the REAL messages, so what is
// checked is what the owner reads about money.
// States: none · error · one / many, closed / open · bookings 0 / 1 / many ·
// reported (open / accepted / rejected) · too late to report.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const { server } = vi.hoisted(() => ({ server: { list: [], detail: {}, posts: [], answer: null, refunded_agorot: null } }));
vi.mock("@/lib/api", () => ({
  default: {
    get: (url) => {
      const id = url.split("/statements/")[1];
      const data = id ? server.detail[id] : server.list;
      return data ? Promise.resolve({ data }) : Promise.reject(new Error("down"));
    },
    post: (url, body) => {
      server.posts.push([url, body]);
      return server.answer();
    },
  },
}));

import BillingStatements from "../components/producer/BillingStatements";

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const MARCH = {
  id: uuid(1),
  month: "2027-03",
  status: "sent",
  bookings: 2,
  value_agorot: 120000,
  threshold_agorot: 100000,
  commission_agorot: 6000,
  subscription_fee_agorot: 0,
  adjustment_agorot: 0,
  total_agorot: 6000,
  report_until: "2027-04-15",
  can_report: true,
  open_reports: 0,
};
const ROW = {
  id: uuid(11),
  kind: "product_order",
  name: null,
  counted_at: "2027-03-10T12:20:00Z",
  quantity: 1,
  value_agorot: 80000,
  commission_agorot: 4000,
  cancelled: false,
  report: null,
};
const SECOND = { ...ROW, id: uuid(12), kind: "event_registration", name: "ערב גבינות", value_agorot: 40000, commission_agorot: 2000 };
const DETAIL = { ...MARCH, rows: [ROW, SECOND] };
const words = he.dashboard.producer.billing.statements;

const show = () =>
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <BillingStatements />
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  server.list = [MARCH];
  server.detail = { [MARCH.id]: DETAIL };
  server.posts = [];
});

describe("the summaries", () => {
  it.each([[6000, 1], [0, 0]])("say once that a summary is not a receipt, when there is something to pay (%i)", async (total, times) => {
    server.list = [{ ...MARCH, total_agorot: total }, { ...MARCH, id: uuid(2), month: "2027-02", total_agorot: total }];
    show();
    await screen.findAllByTestId("billing-summary");
    expect(screen.queryAllByText(words.not_a_receipt)).toHaveLength(times);
  });

  it("shows nothing before the first one", async () => {
    server.list = [];
    const { container } = show();
    // Let the read answer first: with a summary in the list this would fail.
    await act(async () => { await new Promise((done) => setTimeout(done, 0)); });
    expect(container).toBeEmptyDOMElement();
  });

  it("retry reads again after a failure", async () => {
    server.list = null;
    show();
    const error = await screen.findByTestId("billing-summaries-error");
    server.list = [MARCH];
    fireEvent.click(within(error).getByRole("button"));
    expect(await screen.findByTestId("billing-summary")).toBeInTheDocument();
  });

  it("the bookings have their own error with a retry, and an empty line", async () => {
    server.detail = {};
    show();
    const error = await screen.findByTestId("billing-bookings-error");
    server.detail = { [MARCH.id]: { ...DETAIL, rows: [] } };
    fireEvent.click(within(error).getByRole("button"));
    expect(await screen.findByText(words.no_bookings)).toBeInTheDocument();
  });

  it("shows the monthly fee and what was taken off", async () => {
    server.list = [{ ...MARCH, subscription_fee_agorot: 4900, adjustment_agorot: -1000, total_agorot: 9900 }];
    show();
    const card = await screen.findByTestId("billing-summary");
    expect(card).toHaveTextContent(words.fee);
    expect(card).toHaveTextContent(words.lowered);
    expect(card).toHaveTextContent("49");
  });

  it("two orders of one day are told apart by their time", async () => {
    server.detail[MARCH.id] = { ...DETAIL, rows: [ROW, { ...ROW, id: uuid(13), counted_at: "2027-03-10T13:45:00Z" }] };
    show();
    const [first, second] = await screen.findAllByTestId("billing-booking");
    expect(first).toHaveTextContent("14:20");
    expect(second).toHaveTextContent("15:45");
  });

  it("a failed read is an error with a retry, never an empty page", async () => {
    server.list = null;
    show();
    expect(await screen.findByTestId("billing-summaries-error")).toHaveTextContent(words.load_error);
  });

  it("says what is owed, that nothing was charged, and the last day to report", async () => {
    show();
    const card = await screen.findByTestId("billing-summary");
    expect(card).toHaveTextContent("מרץ 2027");
    expect(card).toHaveTextContent("עוד לא חויבתם");
    expect(card).toHaveTextContent("15.04.2027, כולל");
    expect(card).toHaveTextContent("60");
  });

  it("opens the newest one that can be reported on; an older one opens on a tap", async () => {
    const old = { ...MARCH, id: uuid(2), month: "2027-02", status: "due", can_report: false };
    server.list = [MARCH, old];
    server.detail[old.id] = { ...old, rows: [ROW] };
    show();
    const [newest, older] = await screen.findAllByTestId("billing-summary");
    expect(await within(newest).findAllByTestId("billing-booking")).toHaveLength(2);
    expect(within(older).queryByTestId("billing-booking")).toBeNull();
    const toggle = within(older).getByTestId("billing-bookings-toggle");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(await within(older).findByTestId("billing-booking")).toBeInTheDocument();
    expect(within(older).queryByTestId("billing-report-open")).toBeNull();
  });

  it("a month under the amount says why there is no commission", async () => {
    server.list = [{ ...MARCH, status: "nothing_due", bookings: 1, value_agorot: 50000, commission_agorot: 0, total_agorot: 0, report_until: null, can_report: false }];
    show();
    const card = await screen.findByTestId("billing-summary");
    expect(card).toHaveTextContent("ולכן אין עמלה");
    expect(card).toHaveTextContent("הזמנה אחת בתשלום");
    expect(screen.queryByTestId("billing-report-until")).toBeNull();
  });

  it("names a booking by its item, or by its kind once the item is gone", async () => {
    show();
    const [first, second] = await screen.findAllByTestId("billing-booking");
    expect(first).toHaveTextContent("הזמנת מוצרים");
    expect(second).toHaveTextContent("ערב גבינות");
  });
});

describe("reporting a booking", () => {
  const openDialog = async () => {
    show();
    const [first] = await screen.findAllByTestId("billing-booking");
    const opener = within(first).getByTestId("billing-report-open");
    opener.focus(); // a real press does; fireEvent does not
    fireEvent.click(opener);
    return screen.findByTestId("billing-report-dialog");
  };

  it("names the booking, and can be closed without sending", async () => {
    const dialog = await openDialog();
    expect(dialog).toHaveTextContent("הזמנת מוצרים, 10.03.2027");
    expect(dialog).toHaveTextContent("800");
    fireEvent.click(within(dialog).getByRole("button", { name: "ביטול" }));
    expect(screen.queryByTestId("billing-report-dialog")).toBeNull();
    expect(server.posts).toEqual([]);
  });

  it("keeps the words when the window is closed, and drops them on «ביטול»", async () => {
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "לא הגיעו" } });
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("billing-report-dialog")).toBeNull());
    fireEvent.click(screen.getAllByTestId("billing-report-open")[0]);
    const again = await screen.findByTestId("billing-report-dialog");
    expect(within(again).getByRole("textbox")).toHaveValue("לא הגיעו");
    fireEvent.click(within(again).getByRole("button", { name: "ביטול" }));
    fireEvent.click(screen.getAllByTestId("billing-report-open")[0]);
    expect(within(await screen.findByTestId("billing-report-dialog")).getByRole("textbox")).toHaveValue("");
  });

  it("asks what happened before it sends", async () => {
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole("button", { name: words.report_send }));
    expect(await within(dialog).findByText(words.reason_missing)).toBeInTheDocument();
    expect(server.posts).toEqual([]);
  });

  it("sends the booking and shows that it waits for an answer", async () => {
    const reported = { ...ROW, report: { status: "open", reason: "לא הגיעו", answer: null, refunded_agorot: null } };
    server.answer = () => Promise.resolve({ data: { ...DETAIL, open_reports: 1, rows: [reported, SECOND] } });
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "לא הגיעו" } });
    fireEvent.click(within(dialog).getByRole("button", { name: words.report_send }));
    expect(await screen.findByTestId("billing-report-status")).toHaveTextContent(words.report.open);
    expect(server.posts).toEqual([[`/producers/me/billing/statements/${MARCH.id}/reports`, { event_id: ROW.id, reason: "לא הגיעו" }]]);
    expect(screen.queryByTestId("billing-report-dialog")).toBeNull();
    expect(screen.getAllByTestId("billing-report-open")).toHaveLength(1);
    await waitFor(() => expect(screen.getByTestId("billing-bookings")).toHaveFocus());
  });

  it("a refusal stays in the dialog with the text kept", async () => {
    server.answer = () => Promise.reject({ response: { data: { detail: "כבר דיווחתם על ההזמנה הזאת." } } });
    const dialog = await openDialog();
    fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "לא הגיעו" } });
    fireEvent.click(within(dialog).getByRole("button", { name: words.report_send }));
    expect(await within(dialog).findByText("כבר דיווחתם על ההזמנה הזאת.")).toBeInTheDocument();
    expect(within(dialog).getByRole("textbox")).toHaveValue("לא הגיעו");
    // Closing reads the list again, so the booking no longer offers a report.
    server.detail[MARCH.id] = { ...DETAIL, rows: [{ ...ROW, report: { status: "open", reason: "לא הגיעו", answer: null, refunded_agorot: null } }] };
    fireEvent.click(within(dialog).getByRole("button", { name: "ביטול" }));
    expect(await screen.findByTestId("billing-report-status")).toHaveTextContent(words.report.open);
    expect(screen.queryByTestId("billing-report-open")).toBeNull();
  });

  it.each(["accepted", "rejected"])("shows the answer to a report: %s", async (status) => {
    server.detail[MARCH.id] = {
      ...DETAIL,
      rows: [{ ...ROW, cancelled: status === "accepted", report: { status, reason: "לא הגיעו", answer: "דיברנו עם הלקוח", refunded_agorot: null } }],
    };
    show();
    const row = await screen.findByTestId("billing-booking");
    expect(row).toHaveTextContent(words.report[status]);
    expect(row).toHaveTextContent("דיברנו עם הלקוח");
    expect(within(row).queryByTestId("billing-report-open")).toBeNull();
    expect(row).not.toHaveTextContent(words.cancelled);
  });
});
