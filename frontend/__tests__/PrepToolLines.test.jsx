/**
 * MEH-4462 — «מה להכין» and the day sheet carry the day's group buys and
 * surprise bags beside the products.
 *
 * 5-state: group buys 0 / 1 / many and bags 0 / 1 / many on a day; a group
 * still collecting people is told apart; the codes link shows for the owner
 * and not for order staff; the day sheet is not «empty» on a day with only
 * bags. Rendered with the real he.json.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

vi.mock("@/lib/api", () => ({ default: { get: vi.fn() } }));
const auth = vi.hoisted(() => ({ user: null }));
vi.mock("@/lib/auth-context", () => ({ useOptionalAuth: () => ({ user: auth.user }) }));

import OrderPrepList from "@/components/dashboard/orders/OrderPrepList";
import OrderDaySheet from "@/components/dashboard/orders/OrderDaySheet";
import api from "@/lib/api";

const FRI = "2026-12-04";
const ID = (n) => `${n}${n}${n}${n}${n}${n}${n}${n}-1111-4111-8111-111111111111`;
const gb = (over = {}) => ({ id: ID(1), title: "רכש קמח", product_name: "קמח מלא", unit: "שק", units: 5, funded: true, ...over });
const bag = (over = {}) => ({
  id: ID(2), item_name: null, qty_total: 5, reserved: 3,
  pickup_start: `${FRI}T16:00:00Z`, pickup_end: `${FRI}T17:00:00Z`, ...over,
});

const wrap = (node) => (
  <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem">
    {node}
  </NextIntlClientProvider>
);

async function showPrep(day) {
  api.get.mockResolvedValue({ data: { days: [{ day: FRI, lines: [], group_buys: [], bags: [], ...day }] } });
  await act(async () => {
    render(wrap(<OrderPrepList orders={[]} />));
  });
}

describe("«מה להכין» with group buys and bags", () => {
  beforeEach(() => {
    api.get.mockReset();
    auth.user = { role: "producer" };
  });

  it("explains in plain words what the list sums up (Sapir 8/12)", async () => {
    await showPrep({ group_buys: [gb()] });
    expect(screen.getByTestId("whats-this-prep-list")).toBeTruthy();
  });

  // Read after the lists, the card pushed them down (CLS 0.15 on a phone).
  it("the list the page read with its orders is drawn at once, and read again only when the orders change", async () => {
    const orders = [];
    const days = [{ day: FRI, lines: [], group_buys: [gb()], bags: [] }];
    api.get.mockResolvedValue({ data: { days } });
    const { rerender } = render(wrap(<OrderPrepList orders={orders} initial={{ orders, days }} />));
    expect(screen.getByTestId("orders-prep")).toBeTruthy();
    expect(api.get).not.toHaveBeenCalled();
    rerender(wrap(<OrderPrepList orders={[...orders]} initial={{ orders, days }} />));
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(1));
  });

  it("0 of each: a day without them shows no tool line", async () => {
    await showPrep({ lines: [{ product_id: ID(3), variant_id: null, name: "חלה", variant_name: null, confirmed: 2, waiting: 0 }] });
    expect(screen.queryByTestId("orders-prep-group-buy")).toBeNull();
    expect(screen.queryByTestId("orders-prep-bags")).toBeNull();
  });

  it("1 of each, on a day with no product: the units and the bags reserved", async () => {
    await showPrep({ group_buys: [gb()], bags: [bag()] });
    expect(screen.getByTestId("orders-prep-group-buy").textContent).toContain("5 × ⁨קמח מלא⁩ · קבוצת רכישה");
    expect(screen.getByTestId("orders-prep-bags").textContent).toContain("3 × ⁨סל הפתעה⁩ · הוזמנו מתוך 5");
    const links = screen.getAllByTestId("orders-prep-tool-link");
    // Sapir 8/12: the line opens the item itself, not the top of the tool's list.
    expect(links.map((a) => a.getAttribute("href"))).toEqual([`/producer/dashboard/group-buys?gb=${gb().id}`, "/producer/dashboard/rescue"]);
    expect(links[0].textContent).toContain("קמח מלא");
  });

  it("two baskets of one day are told apart by their pickup hours (MEH-4467)", async () => {
    await showPrep({
      bags: [
        bag({ pickup_start: `${FRI}T08:45:00Z`, pickup_end: `${FRI}T10:45:00Z` }),
        bag({ id: ID(6) }),
      ],
    });
    const [noon, evening] = screen.getAllByTestId("orders-prep-bags").map((line) => line.textContent);
    expect(noon).toContain("הוזמנו מתוך 5 · איסוף \u206610:45–12:45\u2069");
    expect(evening).toContain("הוזמנו מתוך 5 · איסוף \u206618:00–19:00\u2069");
  });

  it("many: each group buy and each bag offer is its own line; a single item is named", async () => {
    await showPrep({
      group_buys: [gb(), gb({ id: ID(4), product_name: "שמן זית", units: 2, funded: false })],
      bags: [bag(), bag({ id: ID(5), item_name: "עוגת שמרים", qty_total: 2, reserved: 2 })],
    });
    const groups = screen.getAllByTestId("orders-prep-group-buy");
    expect(groups).toHaveLength(2);
    expect(groups[0].textContent).not.toContain("עוד לא הגיעה ליעד");
    expect(groups[1].textContent).toContain("עוד לא הגיעה ליעד");
    const bags = screen.getAllByTestId("orders-prep-bags");
    expect(bags).toHaveLength(2);
    expect(bags[1].textContent).toContain("2 × ⁨עוגת שמרים⁩");
  });

  it("while the account is unknown, no owner-only link (fails closed)", async () => {
    auth.user = null;
    await showPrep({ group_buys: [gb()] });
    expect(screen.getByTestId("orders-prep-group-buy")).toBeTruthy();
    expect(screen.queryByTestId("orders-prep-tool-link")).toBeNull();
  });

  it("order staff see the lines without the owner-only links", async () => {
    auth.user = { role: "consumer", staff_of: { producer_id: ID(6) } };
    await showPrep({ group_buys: [gb()], bags: [bag()] });
    expect(screen.getByTestId("orders-prep-group-buy")).toBeTruthy();
    expect(screen.queryByTestId("orders-prep-tool-link")).toBeNull();
  });
});

describe("«מה להכין» by the hour it is needed (Sapir 01/01/2027)", () => {
  beforeEach(() => {
    api.get.mockReset();
    auth.user = { role: "producer" };
  });
  const at = (hour) => `${FRI}T${hour}:00:00Z`; // two hours behind the Israel clock in winter
  const line = (n, name, confirmed, next_at, over = {}) => ({ product_id: ID(n), variant_id: null, name, variant_name: null, confirmed, waiting: 0, next_at, ...over });
  const blocks = () => screen.getAllByTestId("orders-prep-hour").map((block) => [
    within(block).queryByRole("heading", { level: 3 })?.textContent.replace(/[\u2066-\u2069]/g, "") ?? null,
    within(block).getAllByRole("listitem").map((row) => row.textContent.replace(/[\u2066-\u2069]/g, "").match(/× (\S+?)(?=לסמן|\s|$)/)[1]),
  ]);

  // A bakery's Friday: the server sends the products by name.
  it("many: products, group buys and bags together, the bigger quantity first, what is over last", async () => {
    await showPrep({
      lines: [line(1, "בריוש", 4, at("10")), line(3, "חלה", 12, at("06")), line(4, "כוסמין", 6, null), line(5, "מחמצת", 18, at("06"))],
      group_buys: [gb({ next_at: at("08") })],
      bags: [bag({ next_at: at("16") })],
    });
    expect(blocks()).toEqual([
      ["מ-08:00", ["מחמצת", "חלה"]],
      ["מ-10:00", ["קמח"]],
      ["מ-12:00", ["בריוש"]],
      ["מ-18:00", ["סל"]],
      ["השעה עברה", ["כוסמין"]],
    ]);
  });

  it("the sizes of a product and their sum stay together, at the first hour of any of them", async () => {
    const size = (n, name, next_at) => line(3, "חלה", 2, next_at, { variant_id: ID(n), variant_name: name, product_limit: 20 });
    await showPrep({ lines: [size(7, "זיתים", at("12")), size(8, "שומשום", at("06")), line(5, "עוגה", 9, at("08"))] });
    expect(blocks()).toEqual([["מ-08:00", ["חלה", "חלה", "חלה"]], ["מ-10:00", ["עוגה"]]]);
  });

  it("1 product: one hour; a weighed line is compared in kilos", async () => {
    await showPrep({ lines: [line(3, "גבינה", 15, at("06"), { price_unit: "100g" }), line(5, "לחם", 3, at("06"))] });
    expect([...screen.getAllByTestId("orders-prep-line")].at(0).textContent).toContain("לחם");
    expect(screen.getAllByTestId("orders-prep-hour")).toHaveLength(1);
  });

  it("an answer with no hours (the server before this) has no hour headings", async () => {
    await showPrep({ lines: [line(3, "חלה", 2, undefined)] });
    expect(blocks()).toEqual([[null, ["חלה"]]]);
  });
});

describe("the day sheet's «מה לארוז»", () => {
  const noOrders = { pickups: [], deliveries: [] };

  it("a day with only bags lists them to pack", () => {
    render(wrap(<OrderDaySheet groups={noOrders} packLines={[]} packFailed={false} packTools={{ group_buys: [], bags: [bag()] }} />));
    expect(screen.getByTestId("order-day-pack").textContent).toContain("3 × ⁨סל הפתעה⁩");
  });

  it("no products and no tools: no pack section", () => {
    render(wrap(<OrderDaySheet groups={noOrders} packLines={[]} packFailed={false} packTools={{ group_buys: [], bags: [] }} />));
    expect(screen.queryByTestId("order-day-pack")).toBeNull();
  });
});
