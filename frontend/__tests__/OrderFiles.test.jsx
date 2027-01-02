/**
 * MEH-3962 follow-up — «הורדת קבצים» on the owner's orders tab.
 *
 * States: nothing is read before a press / the month's file / the year's file
 * / a period with nothing (a sentence, no file) / a refusal in the server's
 * words / another period hides an answer about the last one.
 *
 * Discrimination: send the month when the year is picked → the year case goes
 * red; download an empty file → the «no orders» case goes red.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";

import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));
vi.mock("@/lib/order-customers", async (real) => ({ ...(await real()), downloadCsv: vi.fn() }));
import api from "@/lib/api";
import OrderFiles from "@/components/dashboard/orders/OrderFiles";
import { downloadCsv } from "@/lib/order-customers";

const URL = "/producers/me/product-orders/export";
const order = {
  kind: "product",
  pickup_code: null,
  order_day: "2026-12-05",
  ordered_on: "2026-12-01",
  customer_name: "=שירן",
  status: "cancelled",
  fulfilment: "pickup",
  source: "owner",
  items: [
    { name: "לחם", variant_name: "גדול", qty: 2 },
    { name: "עוגה", variant_name: null, qty: 1 },
  ],
  total_agorot: 15050,
  paid_agorot: 5000,
};
const payment = { paid_on: "2026-12-04", customer_name: "שירן", order_day: "2026-12-05", method: "bit", amount_agorot: 15000 };

const show = (month = "2026-12") =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
      <OrderFiles month={month} current="2026-12" />
    </NextIntlClientProvider>,
  );
const press = (kind) => fireEvent.click(screen.getByTestId(`orders-files-${kind}`));
const period = () => screen.getByRole("combobox", { name: "איזו תקופה להוריד?" });
const pickYear = () => fireEvent.change(period(), { target: { value: "2026" } });

describe("OrderFiles", () => {
  beforeEach(() => {
    api.get.mockReset();
    downloadCsv.mockReset();
  });

  it("reads nothing until a button is pressed", () => {
    show();
    expect(api.get).not.toHaveBeenCalled();
    expect(period()).toHaveDisplayValue("דצמבר 2026");
  });

  it("one list: two years and twelve months, and a month further back joins with its year", () => {
    show("2024-03");
    const values = [...period().options].map((option) => option.value);
    expect(values.slice(0, 5)).toEqual(["2026", "2025", "2024", "2026-12", "2026-11"]);
    expect(values.at(-2)).toBe("2026-01");
    expect(values.at(-1)).toBe("2024-03");
    expect(period()).toHaveDisplayValue("מרץ 2024");
  });

  it("the month's orders: a cancelled one is there and its status says so", async () => {
    api.get.mockResolvedValue({ data: { orders: [order], payments: [] } });
    show();
    press("orders");
    await waitFor(() => expect(downloadCsv).toHaveBeenCalled());
    expect(api.get).toHaveBeenCalledWith(URL, { params: { period: "2026-12" } });
    const [csv, name] = downloadCsv.mock.calls[0];
    expect(name).toBe("orders-2026-12.csv");
    const lines = csv.slice(1).split("\r\n");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(lines[0]).toBe('"סוג ההזמנה","מועד האיסוף או המשלוח","תאריך שליחת ההזמנה","שם הלקוח","מצב ההזמנה","איך הגיעה","המוצרים בהזמנה","סכום ההזמנה (₪)","שולם (₪)"');
    expect(lines[1]).toBe('"הזמנת מוצרים","05.12.2026","01.12.2026","\'=שירן","בוטלה","נוספה ידנית","לחם (גדול), כמות 2; עוגה, כמות 1","150.50","50"');
  });

  it("a product sold by weight says its weight, not how many 100-gram portions", async () => {
    const items = [
      { name: "עגבניות", variant_name: null, qty: 3, price_unit: "100g" },
      { name: "לחם", variant_name: null, qty: 3, price_unit: "unit" },
    ];
    api.get.mockResolvedValue({ data: { orders: [{ ...order, items }], payments: [] } });
    show();
    press("orders");
    await waitFor(() => expect(downloadCsv).toHaveBeenCalled());
    expect(downloadCsv.mock.calls[0][0]).toContain('"300 גרם עגבניות; לחם, כמות 3"');
  });

  it.each([["shipping", he.dashboard.producer.orders.status.parcel_left], ["delivery", "נמסרה"]])("a handed %s order: %s (MEH-4467)", async (fulfilment, word) => {
    api.get.mockResolvedValue({ data: { orders: [{ ...order, status: "handed", fulfilment }], payments: [] } });
    show();
    press("orders");
    await waitFor(() => expect(downloadCsv).toHaveBeenCalled());
    expect(downloadCsv.mock.calls[0][0]).toContain(`"${word}"`);
  });

  it("a group buy and a bag: a code in place of a name, their own words, and no zero for «paid»", async () => {
    const join = { ...order, kind: "group_buy", order_day: null, customer_name: null, pickup_code: "0431", status: "funded", source: "site", items: [{ name: "קמח מלא", variant_name: null, qty: 2 }], total_agorot: 18000, paid_agorot: null };
    const bag = { ...join, kind: "rescue", order_day: "2026-12-07", pickup_code: "7702", status: "reserved", items: [{ name: null, variant_name: null, qty: 1 }], total_agorot: 1500 };
    const cake = { ...bag, items: [{ name: "עוגת גבינה", variant_name: null, qty: 1 }] };
    const rows = [join, { ...join, status: "no_show", total_agorot: null }, bag, { ...bag, status: "handed" }, cake];
    api.get.mockResolvedValue({ data: { orders: rows, payments: [] } });
    show();
    press("orders");
    await waitFor(() => expect(downloadCsv).toHaveBeenCalled());
    const lines = downloadCsv.mock.calls[0][0].split("\r\n");
    expect(lines[1]).toBe('"קבוצת רכישה","","01.12.2026","קוד איסוף 0431","הגיעה ליעד","דרך האתר","קמח מלא, כמות 2","180",""');
    expect(lines[2]).toContain("הלקוח לא הגיע");
    expect(lines[3]).toBe('"סל הפתעה","07.12.2026","01.12.2026","קוד איסוף 7702","מאושרת","דרך האתר","סל הפתעה, כמות 1","15",""');
    expect(lines[2].endsWith('"",""')).toBe(true); // a price that can still drop is no sum
    expect(lines[4]).toContain("נמסרה");
    expect(lines[5].startsWith('"פריט אחד"')).toBe(true);
  });

  it("the year's payments file is the year's", async () => {
    api.get.mockResolvedValue({ data: { orders: [], payments: [payment, payment] } });
    show();
    pickYear();
    press("payments");
    await waitFor(() => expect(downloadCsv).toHaveBeenCalled());
    expect(api.get).toHaveBeenCalledWith(URL, { params: { period: "2026" } });
    const [csv, name] = downloadCsv.mock.calls[0];
    expect(name).toBe("payments-2026.csv");
    expect(csv.split("\r\n")).toHaveLength(3);
    expect(csv).toContain("ביט");
  });

  it("nothing in the period: a sentence and no file, gone when the period changes", async () => {
    api.get.mockResolvedValue({ data: { orders: [], payments: [] } });
    show();
    press("orders");
    expect(await screen.findByText("אין הזמנות בתקופה הזאת, ולכן אין קובץ להורדה.")).toBeInTheDocument();
    expect(downloadCsv).not.toHaveBeenCalled();
    pickYear();
    expect(screen.getByTestId("orders-files-orders-note").textContent).toBe("");
    press("payments");
    expect(await screen.findByText("לא רשמתם תשלומים בתקופה הזאת, ולכן אין קובץ להורדה.")).toBeInTheDocument();
  });

  it("the period waits for the file that is being made, so its answer has a place", async () => {
    let fail;
    api.get.mockReturnValue(new Promise((_, reject) => { fail = reject; }));
    show();
    press("orders");
    expect(period()).toBeDisabled();
    fail({ response: { status: 409, data: { detail: { code: "orders_export_too_many", message: "x" } } } });
    // One announcement: the alert is not inside a status region.
    expect((await screen.findByRole("alert")).closest('[role="status"]')).toBeNull();
    expect(period()).toBeEnabled();
  });

  it("a year too big for one file says to take a month", async () => {
    api.get.mockRejectedValue({ response: { status: 409, data: { detail: { code: "orders_export_too_many", message: "x" } } } });
    show();
    pickYear();
    press("orders");
    expect(await screen.findByText("יש יותר מדי הזמנות לקובץ אחד. אפשר להוריד חודש אחד בכל פעם.")).toBeInTheDocument();
    expect(screen.getByTestId("orders-files-orders")).toBeEnabled();
  });

  it("no status and no source is missing its words", () => {
    const words = he.dashboard.producer.orders.status;
    for (const key of ["pending", "confirmed", "change_proposed", "ready", "handed", "declined", "cancelled", "expired", "no_show"])
      expect(words[key], key).toBeTruthy();
    for (const key of ["open", "funded", "fulfilled", "cancelled"])
      expect(he.my_orders.group_buy_status[key], key).toBeTruthy();
  });
});
