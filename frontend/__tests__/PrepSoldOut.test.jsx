// MEH-4296: «נגמר» on a product row of «מה להכין».
// Cells: the button on a product's first row only (sizes share one); closed /
// asking / after; the answer with 0 orders / 1 / many changed, closed and
// skipped; a WhatsApp text for a confirmed order and none for a waiting one;
// a failed call keeps the question open. Rendered with the real he.json.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("@/lib/auth-context", () => ({ useOptionalAuth: () => ({ user: { role: "producer" } }) }));

import OrderPrepList from "@/components/dashboard/orders/OrderPrepList";
import api from "@/lib/api";
import { shown } from "./helpers/shown-text";
import { orderMessagesOn } from "./helpers/order-messages-on";

const FRI = "2027-03-12";
const P1 = "11111111-1111-4111-8111-111111111111";
const P2 = "22222222-2222-4222-8222-222222222222";
const line = (over = {}) => ({
  product_id: P1, variant_id: null, name: "חלה", variant_name: null,
  confirmed: 3, waiting: 0, limit: null, product_limit: null, ...over,
});
// `source`: "owner" = the business added it itself, so the site messages nobody.
const order = (status, name, total, source = "site") => ({
  id: `0a000000-0000-4000-8000-${name.length}${status.length}0000000000`.slice(0, 36),
  status, source, customer_name: name, customer_phone: "972501234567",
  estimated_total_agorot: total, final_total_agorot: null, delivery_fee_agorot: 0,
});

/** The page: a new orders list on every change, which makes the prep list re-read. */
function Page({ onChanged }) {
  const [orders, setOrders] = useState([]);
  return <OrderPrepList orders={orders} onChanged={(o) => { onChanged(o); setOrders((list) => [...list, o]); }} />;
}

async function show(lines, onChanged = vi.fn()) {
  api.get.mockResolvedValue({ data: { days: [{ day: FRI, lines, group_buys: [], bags: [] }] } });
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <Page onChanged={onChanged} />
    </NextIntlClientProvider>,
  );
  await screen.findByTestId("orders-prep");
  return onChanged;
}

/** «לסמן שאזל» sits in the row's ⋮. */
const menu = async (at = 0) => within((await screen.findAllByTestId("sold-out-menu"))[at]).getByRole("button");
async function ask() {
  fireEvent.click(await menu());
  fireEvent.click(await screen.findByTestId("sold-out-open"));
}

async function soldOut(answer) {
  api.post.mockResolvedValue({ data: answer });
  await ask();
  fireEvent.click(screen.getByTestId("sold-out-yes"));
  await screen.findByTestId("sold-out-result");
}

beforeEach(() => {
  api.get.mockReset();
  api.post.mockReset();
});

describe("«נגמר» in «מה להכין»", () => {
  it("one button per product: a product with two sizes gets it once", async () => {
    await show([
      line({ variant_id: "33333333-3333-4333-8333-333333333333", variant_name: "קטנה" }),
      line({ variant_id: "44444444-4444-4444-8444-444444444444", variant_name: "גדולה" }),
      line({ product_id: P2, name: "עוגה" }),
    ]);
    expect(await screen.findAllByTestId("sold-out-menu")).toHaveLength(2);
    expect(await menu()).toHaveAccessibleName("אפשרויות עבור: חלה");
  });

  it("asks first, and «ביטול» sends nothing", async () => {
    await show([line()]);
    await ask();
    const asked = screen.getByTestId("sold-out-ask");
    expect(asked.textContent).toContain("להסיר את חלה מכל ההזמנות הפתוחות של");
    expect(asked.textContent).toContain(shown("\"אזל כרגע\"")); // the owner is told the menu changes too
    expect(screen.getByTestId("sold-out-yes")).toHaveFocus();
    fireEvent.click(screen.getByTestId("sold-out-no"));
    expect(api.post).not.toHaveBeenCalled();
    expect(await menu()).toHaveFocus();
  });

  it("0 orders: says there is no one to tell", async () => {
    await show([line()]);
    await menu();
    await soldOut({ changed: [], closed: [], skipped: 0, marked: true });
    expect(api.post).toHaveBeenCalledWith("/producers/me/product-orders/sold-out", { product_id: P1, day: FRI });
    const result = screen.getByTestId("sold-out-result");
    expect(result.textContent).toContain("אין הזמנה פתוחה עם חלה ביום הזה");
    expect(result.textContent).toContain(shown("\"אזל כרגע\""));
    expect(within(result).queryByTestId("sold-out-tell")).toBeNull();
  });

  it("1 changed, waiting: one line, no WhatsApp yet; the board gets the order", async () => {
    const onChanged = await show([line()]);
    await menu();
    const waiting = order("pending", "דנה לוי", 9000);
    await soldOut({ changed: [waiting], closed: [], skipped: 0, marked: false });
    const result = screen.getByTestId("sold-out-result");
    expect(result.textContent).toContain("הסרנו את חלה מהזמנה אחת, והסכום שלה ירד.");
    expect(result.textContent).toContain("עדיין פתוח להזמנה באתר"); // a staff call: the menu is untouched
    expect(within(result).queryByTestId("sold-out-tell")).toBeNull();
    expect(onChanged).toHaveBeenCalledWith(waiting);
  });

  it("many: changed, closed and skipped are each said; confirmed ones get a WhatsApp text", async () => {
    const onChanged = await show([line()]);
    await menu();
    const confirmed = [order("confirmed", "דנה לוי", 9000), order("ready", "רון כהן", 4500)];
    const closed = [order("declined", "מיה", 0), order("cancelled", "נועה", 0)];
    await soldOut({ changed: [...confirmed, order("pending", "אבי", 3000)], closed, skipped: 2, marked: true });
    const result = screen.getByTestId("sold-out-result");
    expect(result.textContent).toContain("הסרנו את חלה מ-3 הזמנות");
    expect(result.textContent).toContain("שתי הזמנות בוטלו כי היה בהן רק חלה");
    expect(result.textContent).toContain("שתי הזמנות שכבר אושרו השתנו");
    expect(result.textContent).toContain("שתי הזמנות לא שונו");
    const tell = within(result).getAllByTestId("sold-out-tell");
    expect(tell).toHaveLength(2);
    const href = decodeURIComponent(tell[0].getAttribute("href"));
    expect(href).toContain("https://wa.me/972501234567");
    expect(href).toContain("שלום דנה, מצטערים, המלאי של חלה נגמר, ולכן הסרנו את המוצר מההזמנה שלכם ל");
    expect(href).toContain("הסכום החדש לתשלום: 90\u00A0₪");
    expect(onChanged).toHaveBeenCalledTimes(5);
    fireEvent.click(screen.getByTestId("sold-out-close"));
    expect(screen.queryByTestId("sold-out-result")).toBeNull();
  });

  // MEH-4875: the buyers who asked for a word first, 1 / many, and each one's own tap.
  it("asked orders stay, are named with what the buyer chose, and come off one at a time", async () => {
    const onChanged = await show([line()]);
    const dana = { ...order("confirmed", "דנה", 6000), runs_out: "ask" };
    const avi = { ...order("confirmed", "אבי כהן", 9000), runs_out: "replace" };
    await soldOut({ changed: [], closed: [], skipped: 0, asked: [dana, avi], marked: true });
    const [first, second] = screen.getAllByTestId("sold-out-asked");
    expect(within(first).getByText("אם משהו נגמר: לדבר קודם עם הלקוח")).toBeInTheDocument();
    expect(within(second).getByText("אם משהו נגמר: להחליף במשהו דומה")).toBeInTheDocument();
    expect(within(first).getByRole("link").getAttribute("href")).toContain("972501234567");

    api.post.mockRejectedValueOnce(new Error("offline"));
    fireEvent.click(within(first).getByTestId("sold-out-asked-yes"));
    await within(first).findByRole("alert");
    expect(screen.getAllByTestId("sold-out-asked")).toHaveLength(2);

    // An answer that changed nothing is not a success: the row stays.
    api.post.mockResolvedValueOnce({ data: { changed: [], closed: [], skipped: 0, asked: [], marked: false } });
    fireEvent.click(within(first).getByTestId("sold-out-asked-yes"));
    await vi.waitFor(() => expect(within(first).getByTestId("sold-out-asked-yes")).toBeEnabled());
    expect(within(first).getByRole("alert")).toBeInTheDocument();
    expect(screen.getAllByTestId("sold-out-asked")).toHaveLength(2);

    api.post.mockResolvedValue({ data: { changed: [{ ...dana, estimated_total_agorot: 3000 }], closed: [], skipped: 0, asked: [], marked: false } });
    fireEvent.click(within(first).getByTestId("sold-out-asked-yes"));
    await screen.findByTestId("sold-out-tell");
    expect(api.post).toHaveBeenLastCalledWith("/producers/me/product-orders/sold-out", { product_id: P1, day: FRI, order_id: dana.id });
    expect(screen.getAllByTestId("sold-out-asked")).toHaveLength(1);
    expect(screen.getByText(/אחת לא שונתה/)).toBeInTheDocument();
    expect(screen.getByTestId("sold-out-result")).toHaveFocus();
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("closed: an order the business added itself is said apart, with no promise of a message", async () => {
    await show([line()]);
    await menu();
    const own = { ...order("cancelled", "נועה", 0), source: "owner" };
    await soldOut({ changed: [], closed: [own], skipped: 0, marked: true });
    const text = screen.getByTestId("sold-out-result").textContent;
    expect(text).toContain("הזמנה אחת שהוספתם בעצמכם בוטלה");
    expect(text).toContain("לא נשלחת הודעה");
    expect(text).not.toContain("ללקוח נשלחת הודעה על הביטול");
  });

  it("closed: one from the site and one of her own get a line each", async () => {
    await show([line()]);
    await menu();
    const site = { ...order("cancelled", "מיה", 0), source: "site" };
    const own = { ...order("declined", "נועה", 0), source: "owner" };
    await soldOut({ changed: [], closed: [site, own], skipped: 0, marked: true });
    const text = screen.getByTestId("sold-out-result").textContent;
    expect(text).toContain("הזמנה אחת בוטלה כי היה בה רק חלה. ללקוח נשלחת הודעה");
    expect(text).toContain("הזמנה אחת שהוספתם בעצמכם בוטלה");
  });

  // MEH-4467: how many of the confirmed customers the site emails; the WhatsApp stays.
  it.each([
    [undefined, null], [0, null],
    [1, "לקוח אחד יקבל על זה גם מייל מהאתר."],
    [3, "3 לקוחות יקבלו על זה גם מייל מהאתר."],
  ])("emailed: %s", async (emailed, text) => {
    await show([line()]);
    await menu();
    await soldOut({ changed: [order("confirmed", "דנה לוי", 9000)], closed: [], skipped: 0, emailed, marked: true });
    expect(screen.queryByTestId("sold-out-emailed")?.textContent ?? null).toBe(text);
    expect(screen.getAllByTestId("sold-out-tell")).toHaveLength(1);
  });

  // Once ORDER_UPDATES_LIVE is on: the site tells who ordered on it, and she is not sent to write to them.
  describe("with the messages on", () => {
    orderMessagesOn();

    it.each([
      [undefined, null], [0, null],
      [1, "לקוח אחד יקבל מהאתר הודעה על השינוי."],
      [3, "3 לקוחות יקבלו מהאתר הודעה על השינוי."],
    ])("told: %s", async (emailed, text) => {
      await show([line()]);
      await menu();
      await soldOut({ changed: [order("confirmed", "דנה לוי", 9000)], closed: [], skipped: 0, emailed, marked: true });
      expect(screen.queryByTestId("sold-out-emailed")?.textContent ?? null).toBe(text);
      expect(screen.queryByTestId("sold-out-tell")).toBeNull();
    });

    it("an order she added is hers to tell", async () => {
      await show([line()]);
      await menu();
      const changed = [order("confirmed", "דנה לוי", 9000, "owner"), order("ready", "רון כהן", 4500, "owner"), order("confirmed", "גל", 7000)];
      await soldOut({ changed, closed: [], skipped: 0, emailed: 1, marked: true });
      expect(screen.getByTestId("sold-out-result").textContent).toContain("שתי הזמנות שהוספתם בעצמכם השתנו");
      expect(screen.getAllByTestId("sold-out-tell")).toHaveLength(2);
    });
  });

  it("a failed call keeps the question open with the error", async () => {
    await show([line()]);
    await ask();
    api.post.mockRejectedValue(new Error("down"));
    fireEvent.click(screen.getByTestId("sold-out-yes"));
    await screen.findByText(he.dashboard.producer.orders.actions.failed);
    expect(screen.getByTestId("sold-out-ask")).toBeTruthy();
    expect(screen.queryByTestId("sold-out-result")).toBeNull();
  });

  it("keeps the successful receipt and its follow-up when the prep refresh fails", async () => {
    const onChanged = await show([line()]);
    await menu();
    const changed = order("confirmed", "לקוח דמה", 9000);
    api.get
      .mockRejectedValueOnce(new Error("prep refresh failed"))
      .mockResolvedValueOnce({ data: { days: [] } });
    api.post.mockResolvedValue({ data: { changed: [changed], closed: [], skipped: 0, marked: true } });

    await ask();
    fireEvent.click(screen.getByTestId("sold-out-yes"));
    await screen.findByTestId("orders-prep-failed");

    expect(screen.getByTestId("sold-out-result")).toBeTruthy();
    expect(screen.getAllByTestId("sold-out-tell")).toHaveLength(1);
    expect(screen.queryByTestId("sold-out-menu")).toBeNull();
    expect(onChanged).toHaveBeenCalledWith(changed);

    fireEvent.click(screen.getByTestId("orders-prep-retry"));
    await vi.waitFor(() => expect(screen.queryByTestId("orders-prep-failed")).toBeNull());
    expect(api.get).toHaveBeenCalledTimes(3);
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("sold-out-result")).toBeTruthy();
  });

  it("the result stays when the re-read list no longer has the product", async () => {
    await show([line()]);
    await menu();
    // After the move the orders change, the list is read again, and the day is empty.
    api.get.mockResolvedValue({ data: { days: [] } });
    await soldOut({ changed: [order("confirmed", "דנה לוי", 9000)], closed: [], skipped: 0, marked: true });
    await vi.waitFor(() => expect(screen.queryByTestId("orders-prep")).toBeNull());
    expect(api.get).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("sold-out-result")).toBeTruthy();
    expect(screen.getAllByTestId("sold-out-tell")).toHaveLength(1);
  });
});
