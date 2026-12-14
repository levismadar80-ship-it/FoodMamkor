// MEH-4461: order staff see today's surprise-bag codes on the orders board and
// mark one «נמסר»; never «לא הגיע», paid or a link to the owner's screens.
// Cells: bag rows 0 (no card) / 1 / many × reserved / handed / cancelled;
// the owner's board (handOver off) keeps the link and shows no code.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import he from "../messages/he.json";

const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn() }));
vi.mock("@/lib/api", () => ({ default: apiMock }));
vi.mock("@/lib/rescue", () => ({ rescueBagsEnabled: vi.fn(() => true) }));
vi.mock("next/navigation", () => ({ notFound: vi.fn() }));
vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a>,
}));

import OrdersBoard from "@/components/dashboard/orders/OrdersBoard";
import { bagsFromReservations, loadStaffToolItems, toolLists } from "@/lib/owner-tool-items";

const S = he.rescue.dashboard.status;
const NOW = new Date("2026-12-14T09:00:00Z"); // 11:00 in Israel
const TODAY = "2026-12-14";
const res = (n, over = {}) => ({
  id: `r-${n}`, offer_id: "o-1", date: TODAY, qty: 1, pickup_code: `100${n}`, status: "reserved",
  pickup_start: "2026-12-14T15:00:00Z", pickup_end: "2026-12-14T17:00:00Z", created_at: "2026-12-14T08:00:00Z", ...over,
});
const wrap = (ui) =>
  render(
    <NextIntlClientProvider locale="he" messages={he} timeZone="Asia/Jerusalem" now={NOW}>
      {ui}
    </NextIntlClientProvider>,
  );

beforeEach(() => {
  apiMock.get.mockReset();
  apiMock.post.mockReset();
});

describe("bagsFromReservations", () => {
  it("no rows: no bag", () => {
    expect(bagsFromReservations([], TODAY)).toEqual([]);
  });
  it("many rows of two offers, one tomorrow: one bag per offer of today, cancelled not counted", () => {
    const bags = bagsFromReservations(
      [res(1, { qty: 2 }), res(2, { status: "cancelled" }), res(3, { offer_id: "o-2" }), res(4, { date: "2026-12-15" })],
      TODAY,
    );
    expect(bags.map((b) => [b.id, b.qty_total, b.orders.length])).toEqual([["o-1", 2, 2], ["o-2", 1, 1]]);
  });
  it("a bag whose every row was cancelled is left out", () => {
    expect(bagsFromReservations([res(1, { status: "cancelled" })], TODAY)).toEqual([]);
  });
});

describe("loadStaffToolItems", () => {
  it("reads only the two routes staff may read, and makes today's bags", async () => {
    apiMock.get.mockImplementation((url) => Promise.resolve({ data: url.includes("rescue") ? [res(1)] : [] }));
    const tools = await loadStaffToolItems(NOW);
    expect(apiMock.get.mock.calls.map((c) => c[0]).sort()).toEqual(["/producers/me/group-buys", "/producers/me/rescue/orders"]);
    expect(tools.bagsToday).toHaveLength(1);
    expect(tools.bagsHistory).toEqual([]);
  });
});

describe("the staff board (handOver)", () => {
  const board = (rows, handOver = true) => {
    wrap(
      <OrdersBoard
        orders={[]}
        onChanged={() => {}}
        tools={toolLists({ groupBuys: [], bagsToday: bagsFromReservations(rows, TODAY), bagsHistory: [] }, NOW)}
        handOver={handOver}
      />,
    );
    fireEvent.click(screen.getByTestId("orders-tab-today"));
  };

  it("one code, reserved: «נמסר» posts to the bag's handed route and the row turns «נמסר»", async () => {
    apiMock.post.mockResolvedValue({ data: { id: "r-1", status: "handed", handed_at: "2026-12-14T15:10:00Z" } });
    board([res(1)]);
    const card = screen.getByTestId("tool-card-bag");
    expect(within(card).getByText("1001")).toBeTruthy();
    // Staff can't read the offer's total, so no «X מתוך Y» line.
    expect(card.textContent).not.toContain("מתוך");
    expect(within(card).queryByTestId("tool-card-link")).toBeNull();
    expect(within(card).queryByText(S.no_show)).toBeNull();
    fireEvent.click(within(card).getByTestId("bag-code-handed"));
    await waitFor(() => expect(apiMock.post).toHaveBeenCalledWith("/rescue/orders/r-1/handed"));
    await waitFor(() => expect(within(card).queryByTestId("bag-code-handed")).toBeNull());
    expect(within(card).getByText(S.handed)).toBeTruthy();
  });

  it("many codes: reserved first with a button each; handed and cancelled show their word", () => {
    board([res(1, { status: "handed" }), res(2), res(3, { status: "cancelled" }), res(4)]);
    const rows = screen.getAllByTestId("bag-code-row");
    expect(rows.map((r) => r.textContent.slice(0, 4))).toEqual(["1002", "1004", "1001", "1003"]);
    expect(screen.getAllByTestId("bag-code-handed")).toHaveLength(2);
    expect(screen.getByText(S.cancelled)).toBeTruthy();
  });

  it("a failed hand-over shows the error and keeps the button", async () => {
    apiMock.post.mockRejectedValue({ response: { data: { detail: "nope" } } });
    board([res(1)]);
    fireEvent.click(screen.getByTestId("bag-code-handed"));
    expect(await screen.findByText("nope")).toBeTruthy();
    expect(screen.getByTestId("bag-code-handed")).toBeTruthy();
  });

  it("the owner's board (handOver off): the link, no code", () => {
    board([res(1)], false);
    const card = screen.getByTestId("tool-card-bag");
    expect(within(card).getByTestId("tool-card-link")).toBeTruthy();
    expect(within(card).queryByText("1001")).toBeNull();
    expect(card.textContent).toContain("מתוך");
  });
});

describe("loadStaffToolItems with bags off", () => {
  it("reads no bag route and returns no bag", async () => {
    const { rescueBagsEnabled } = await import("@/lib/rescue");
    rescueBagsEnabled.mockReturnValueOnce(false);
    apiMock.get.mockResolvedValue({ data: [] });
    const tools = await loadStaffToolItems(NOW);
    expect(apiMock.get.mock.calls.map((c) => c[0])).toEqual(["/producers/me/group-buys"]);
    expect(tools.bagsToday).toEqual([]);
  });
  it("a refused bag read (403) leaves an empty list, not a failure", async () => {
    apiMock.get.mockImplementation((url) => (url.includes("rescue") ? Promise.reject({ response: { status: 403 } }) : Promise.resolve({ data: [] })));
    expect((await loadStaffToolItems(NOW)).bagsToday).toEqual([]);
  });
});
