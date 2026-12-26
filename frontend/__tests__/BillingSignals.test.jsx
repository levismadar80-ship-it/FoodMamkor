// MEH-3180: the admin's list of what is worth a look, with the REAL messages.
// States: loading · error with a retry · 0 / 1 / many businesses.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const { server } = vi.hoisted(() => ({ server: { page: null } }));
vi.mock("@/lib/api", () => ({
  default: {
    get: () => (server.page ? Promise.resolve({ data: server.page }) : Promise.reject(new Error("down"))),
  },
}));

import BillingSignals from "../components/admin/BillingSignals";

const words = he.admin.billing.signals;
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ROW = {
  producer_id: uuid(1),
  name: "משק הדגן",
  accepted_orders: 0,
  cancelled_orders: 0,
  reentered_orders: 0,
  high_delivery_fee: 0,
  no_shows: 0,
  contested_no_shows: 0,
  not_received: 0,
  paid_more: 0,
  received_though_cancelled: 0,
  called_off_items: 0,
  called_off_sign_ups: 0,
  shares_contact_with: [],
};
const show = () =>
  render(
    <NextIntlClientProvider locale="he" messages={he}>
      <BillingSignals />
    </NextIntlClientProvider>,
  );
const lines = (card) => within(card).getAllByRole("listitem").map((li) => li.textContent);

beforeEach(() => {
  server.page = { days: 90, rows: [] };
});

describe("BillingSignals", () => {
  it("says there is nothing to check when the list is empty", async () => {
    show();
    expect(await screen.findByText("לא נמצא משהו שכדאי לבדוק ב-90 הימים האחרונים.")).toBeInTheDocument();
    expect(screen.queryByTestId("admin-billing-signal")).toBeNull();
  });

  it("shows one business with only the lines that happened, and links to its page", async () => {
    server.page.rows = [{ ...ROW, accepted_orders: 5, cancelled_orders: 1, called_off_items: 2, called_off_sign_ups: 7 }];
    show();
    const card = await screen.findByTestId("admin-billing-signal");
    expect(within(card).getByText("5 הזמנות אושרו בתקופה הזאת.")).toBeInTheDocument();
    expect(lines(card)).toEqual([
      "בית העסק ביטל הזמנה אחת אחרי שאישר אותה.",
      "שני אירועים או סדנאות שכבר היו בהם הרשמות בוטלו או נמחקו. הרשמות שבוטלו: 7.",
    ]);
    expect(within(card).getByRole("link", { name: "משק הדגן" })).toHaveAttribute(
      "href",
      expect.stringContaining(`/admin/producers/${uuid(1)}/edit`),
    );
    expect(screen.getByText(/והרשימה לא משנה את החיוב/)).toBeInTheDocument();
  });

  it("shows many businesses, each with its own lines", async () => {
    server.page.rows = [
      { ...ROW, no_shows: 3, contested_no_shows: 2, not_received: 1, paid_more: 1, received_though_cancelled: 1 },
      { ...ROW, producer_id: uuid(2), name: "מאפיית הכפר", shares_contact_with: ["משק א", "משק ב"] },
    ];
    show();
    const [first, second] = await screen.findAllByTestId("admin-billing-signal");
    expect(lines(first)).toEqual([
      "ב-3 הזמנות בית העסק סימן שהלקוח לא הגיע.",
      "בשתי הזמנות שסומנו כך הלקוח ענה שכן הגיע.",
      "בהזמנה אחת הלקוח ענה שלא קיבל אותה.",
      "בהזמנה אחת הלקוח ענה ששילם יותר מהסכום שבהזמנה.",
      "בית העסק ביטל הזמנה אחת, והלקוח ענה שקיבל אותה בכל זאת.",
    ]);
    expect(lines(second)).toEqual(["הטלפון או המייל של בית העסק מופיעים גם אצל: משק א, משק ב."]);
  });

  it("a failed read says so and tries again", async () => {
    const page = server.page;
    server.page = null;
    show();
    const error = await screen.findByTestId("admin-billing-signals-error");
    expect(error).toHaveTextContent(words.load_error);
    server.page = page;
    fireEvent.click(within(error).getByRole("button"));
    expect(await screen.findByText(/לא נמצא משהו שכדאי לבדוק/)).toBeInTheDocument();
  });
});
