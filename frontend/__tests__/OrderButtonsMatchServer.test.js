/**
 * Module:   OrderButtonsMatchServer.test
 * Purpose:  The buttons on an order card are the moves the server lets the
 *           business make, for every status: no button that is refused, and no
 *           move without a button (MEH-4821).
 * Does NOT: check when a button shows (the hour, the fulfilment), or the moves
 *           of the buyer: the server sends those as can_cancel and answer_options.
 * Related:  TRANSITIONS in backend/app/services/product_order_state.py ·
 *           AdminGroupBuysTransitions.test.jsx (the same for group buys).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buttonsFor } from "@/components/dashboard/orders/OrderActions";
import { ORDER_STATUSES } from "@/lib/server-lists";

// Python source on purpose: the table has no copy on the site.
const SOURCE = readFileSync(resolve(__dirname, "../../backend/app/services/product_order_state.py"), "utf8");
const TABLE = SOURCE.split(/^TRANSITIONS: /m)[1].split(/^\}/m)[0];
const SERVER = Object.fromEntries(
  [...TABLE.matchAll(/^ {4}"(\w+)": \{(.*?)\},?$/gms)].map(([, from, moves]) => [
    from,
    [...moves.matchAll(/"(\w+)": ([^,]*_BUSINESS[^,]*),/g)].map(([, to]) => to).sort(),
  ]),
);
const LEADS_TO = {
  confirm: "confirmed", price: "change_proposed", propose: "change_proposed", decline: "declined",
  cancel: "cancelled", ready: "ready", handed: "handed", no_show: "no_show",
};
const START = new Date("2027-01-03T08:00:00Z");
const END = new Date("2027-01-03T10:00:00Z");
const AFTER = new Date("2027-01-03T12:00:00Z");

const order = (/** @type {string} */ status, /** @type {string} */ fulfilment, is_custom = false) => ({
  status, fulfilment, is_custom, source: "site", customer_phone: "0501234567",
  slot_start: START.toISOString(), slot_end: END.toISOString(),
});

describe("order buttons and the server's moves", () => {
  it("reads the whole table", () => {
    expect(Object.keys(SERVER).sort()).toEqual([...ORDER_STATUSES].sort());
    expect(SERVER.confirmed).toEqual(["cancelled", "handed", "no_show", "ready"]);
  });

  it.each([...ORDER_STATUSES])("%s", (status) => {
    const moves = ["pickup", "delivery", "shipping"]
      .flatMap((kind) => [order(status, kind), order(status, kind, true)])
      .flatMap((o) => buttonsFor(o, AFTER))
      // Taking back a wrong mark is a route of its own (reopen_no_show).
      .filter((button) => button.key !== "undo_no_show")
      .map((button) => /** @type {Record<string, string>} */ (LEADS_TO)[button.key] ?? button.key);
    expect([...new Set(moves)].sort()).toEqual(SERVER[status]);
  });
});
