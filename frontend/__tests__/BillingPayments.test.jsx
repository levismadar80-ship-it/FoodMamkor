// MEH-3180: what each business owes and the payments the admin writes down,
// with the REAL messages.
// States: error · 0 / 1 / many businesses × 0 / 1 / many payments · each dialog.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";
import { israelToday } from "../lib/israel-date";

const { server } = vi.hoisted(() => ({ server: { rows: null, posts: [], answer: null } }));
vi.mock("@/lib/api", () => ({
  default: {
    get: () => (server.rows ? Promise.resolve({ data: server.rows }) : Promise.reject(new Error("down"))),
    post: (url, body) => {
      server.posts.push([url, body]);
      return server.answer();
    },
  },
}));

const toastMock = vi.hoisted(() => ({ success: vi.fn() }));
vi.mock("@/lib/toast", () => ({ showToast: toastMock }));

import BillingPayments from "../components/admin/BillingPayments";

const words = he.admin.billing.payments;
const save = he.dashboard.producer.orders.payments.save;
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const PAID = { id: uuid(9), amount_agorot: 5000, paid_on: "2027-04-16", way: "bit", reference: "8841", reversed: false };
const OWES = { producer_ref: uuid(1), business: "משק הדגן", balance_agorot: 5000, due_on: "2027-04-30", payments: [] };
const AHEAD = { producer_ref: uuid(2), business: "מאפיית הכפר", balance_agorot: -1000, due_on: null, payments: [PAID, { ...PAID, id: uuid(8), reversed: true }] };

const show = () =>
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <BillingPayments />
    </NextIntlClientProvider>,
  );
const press = (name, box = document.body) => fireEvent.click(within(box).getByRole("button", { name }));
const cards = () => screen.findAllByTestId("admin-billing-account");

beforeEach(() => {
  server.rows = [OWES, AHEAD];
  server.posts = [];
  server.answer = () => Promise.resolve({ data: null });
});

describe("BillingPayments", () => {
  it("a failed read is an error, never «עוד לא חויב»", async () => {
    server.rows = null;
    show();
    const failed = await screen.findByTestId("admin-billing-payments-error");
    expect(failed).toHaveTextContent(words.load_error);
    expect(screen.queryByText(words.empty)).toBeNull();
    server.rows = [];
    fireEvent.click(within(failed).getByRole("button"));
    expect(await screen.findByText(words.empty)).toBeInTheDocument();
  });

  it("says who owes, who is ahead, and which payment was taken back", async () => {
    server.rows = [OWES, AHEAD, { ...OWES, producer_ref: uuid(3), balance_agorot: 0, due_on: null }];
    show();
    const [owes, ahead, even] = await cards();
    expect(owes).toHaveTextContent("חוב: 50 ₪");
    expect(owes).toHaveTextContent("30.04.2027");
    expect(ahead).toHaveTextContent("זיכוי לחיובים הבאים: 10 ₪");
    expect(even).toHaveTextContent(words.even);
    const [live, undone] = within(ahead).getAllByTestId("admin-billing-payment");
    expect(live).toHaveTextContent("ביט");
    expect(within(live).getByRole("button")).toHaveTextContent(words.undo.button);
    expect(undone).toHaveTextContent(words.undone);
    expect(within(undone).queryByRole("button")).toBeNull();
  });

  it("writes a payment in agorot, and an empty form sends nothing", async () => {
    show();
    const [owes] = await cards();
    press(words.add.button, owes);
    const dialog = await screen.findByTestId("admin-billing-add-payment");
    press(save, dialog);
    expect(dialog).toHaveTextContent(words.add.missing);
    expect(server.posts).toEqual([]);
    fireEvent.change(within(dialog).getByLabelText(words.add.amount), { target: { value: "49.9" } });
    fireEvent.change(within(dialog).getByLabelText(words.add.way), { target: { value: "bit" } });
    fireEvent.change(within(dialog).getByLabelText(words.add.reference), { target: { value: "77" } });
    press(save, dialog);
    await waitFor(() => expect(screen.queryByTestId("admin-billing-add-payment")).toBeNull());
    expect(server.posts).toEqual([
      // eslint-disable-next-line no-restricted-syntax -- a test, not a screen
      [`/admin/billing/accounts/${OWES.producer_ref}/payments`, { amount_agorot: 4990, paid_on: israelToday(), way: "bit", reference: "77" }],
    ]);
  });

  it("a refusal stays in the dialog with what was typed", async () => {
    server.answer = () => Promise.reject({ response: { data: { detail: { code: "billing_payment_future", message: "תאריך התשלום לא יכול להיות בעתיד." } } } });
    show();
    const [owes] = await cards();
    press(words.add.button, owes);
    const dialog = await screen.findByTestId("admin-billing-add-payment");
    fireEvent.change(within(dialog).getByLabelText(words.add.amount), { target: { value: "50" } });
    fireEvent.change(within(dialog).getByLabelText(words.add.reference), { target: { value: "77" } });
    press(save, dialog);
    expect(await within(dialog).findByText("תאריך התשלום לא יכול להיות בעתיד.")).toBeInTheDocument();
    expect(within(dialog).getByLabelText(words.add.reference)).toHaveValue("77");
  });

  it("a payment is taken back only after a confirmation", async () => {
    show();
    const [, ahead] = await cards();
    press(words.undo.button, ahead);
    const dialog = await screen.findByTestId("admin-billing-undo-payment");
    // «ביטול» beside «ביטול הרישום» reads as the same act: the way out is «חזרה», as in every such window.
    expect(within(dialog).getByRole("button", { name: he.common.back })).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: he.admin.common.cancel })).toBeNull();
    expect(dialog).toHaveTextContent("מאפיית הכפר");
    expect(server.posts).toEqual([]);
    press(words.undo.button, dialog);
    await waitFor(() => expect(server.posts).toEqual([[`/admin/billing/payments/${PAID.id}/reverse`, undefined]]));
  });
});
