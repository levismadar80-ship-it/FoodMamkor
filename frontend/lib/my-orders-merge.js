// @ts-check

/**
 * Module:   my-orders-merge
 * Purpose:  MEH-3698 — turn the three buyer lists (product orders, group buys,
 *           surprise bags) into the one «ההזמנות שלי» list: one row shape, a
 *           kind per row, split into «פעילות» (nearest first) and «קודמות»
 *           (newest first).
 * Does NOT: fetch, translate or render — MyOrdersClient.jsx does. Pure, so the
 *           0 / 1 / many matrix is tested without a page.
 * Related:  app/[locale]/my-orders/MyOrdersClient.jsx · MyOrdersRow.jsx,
 *           backend/app/routers/product_order_buyer.py (orders),
 *           backend/app/routers/group_buy_mine.py (group buys),
 *           backend/app/services/rescue_reads.py `my_reservation_history` (bags)
 * History:  MEH-3698 (creation); MEH-4066 (what + image per row);
 *           MEH-4467 (a group buy closed to joins)
 */

import { parseNaiveUtc } from "@/lib/dates";
import { groupBuyJoinState } from "@/lib/group-buy-join";
import { statusWord } from "@/lib/parcel"; // MEH-4467
import { ORDER_CLOSED_STATUSES } from "@/lib/server-lists";

/** An order in one of these is over: nothing more will happen to it. */
export const ORDER_CLOSED = new Set(ORDER_CLOSED_STATUSES);

/**
 * @typedef {{
 *   kind: "order" | "group_buy" | "bag",
 *   id: string,
 *   href: string,
 *   business: string,
 *   what: { name: string, more: number } | null,
 *   image: string | null,
 *   status: string,
 *   when: Date | string,
 *   sortAt: number,
 *   active: boolean,
 * }} MyOrderRow
 * `when` is what the row prints (a Date, or a calendar day "YYYY-MM-DD");
 * `sortAt` is the same moment in ms, for ordering.
 * MEH-4066: `what` is what was ordered — the first line's name and how many
 * more lines it has (null for a bag, which has no name of its own); `image`
 * is the business's first photo, or null.
 */

/** @param {any[] | undefined} items @returns {{ name: string, more: number } | null} */
function orderWhat(items) {
  const named = (items ?? []).filter((i) => i?.name?.trim());
  const [first] = named;
  if (!first) return null;
  const more = named.length - 1;
  // The variant only on a one-item order: «קופסה של 12 ועוד 2» reads as one
  // number (seen in the MEH-4066 screenshots).
  const variant = more === 0 ? first.variant_name?.trim() : null;
  return { name: variant ? `${first.name.trim()} · ${variant}` : first.name.trim(), more };
}

/** @param {string} day "YYYY-MM-DD" @returns {number} noon UTC that day */
function rescueDayNoonMs(day) {
  return new Date(`${day}T12:00:00Z`).getTime();
}

/** @param {any} o @returns {MyOrderRow} */
function orderRow(o) {
  const active = !ORDER_CLOSED.has(o.status);
  // A running order prints and sorts by its pickup slot, like the bag and
  // group-buy rows beside it. A closed one by the day it was sent: a declined
  // order's slot never happened (the MEH-3525 list printed that day).
  const at = new Date(active && o.slot_start ? o.slot_start : o.created_at);
  return {
    kind: "order", id: o.id, href: `/order/${o.id}`, business: o.producer_name,
    what: orderWhat(o.items), image: o.producer_image_url ?? null,
    // MEH-4821: she did not answer a change the business offered, so it was
    // cancelled. «לא נענתה בזמן» would say the business did not answer her.
    status: o.lapsed_proposal ? "cancelled" : statusWord(o), when: at, sortAt: at.getTime(), active,
  };
}

/**
 * MEH-4467: "open" is only the group's stage. A row says «open to join» while
 * people really can; a deadline that passed before the daily job says nothing.
 * @param {any} gb @param {Date} now @returns {string}
 */
function groupBuyStatus(gb, now) {
  if (gb.status !== "open") return gb.status;
  const state = groupBuyJoinState(gb, now);
  return state === "open" && gb.full ? "full" : state;
}

/** @param {any} gb @param {Date} now @returns {MyOrderRow} */
function groupBuyRow(gb, now) {
  // The schema requires a deadline; a value that does not parse still must
  // not throw the whole list away, so it reads as "now".
  const deadline = parseNaiveUtc(gb.deadline) ?? now;
  // Same reading as group_buy_mine.running(): funded, or open before its
  // deadline. An open group past it waits for the expiry job: not running.
  const active = gb.status === "funded" || (gb.status === "open" && deadline > now);
  const pickup = gb.pickup_starts_at ? parseNaiveUtc(gb.pickup_starts_at) : null;
  const at = active && pickup ? pickup : deadline;
  return {
    kind: "group_buy", id: gb.id, href: `/group-buys/${gb.id}`,
    // A group always has a title; the business name can be missing (MEH-4066:
    // then the row prints the title once, not twice).
    business: gb.producer_name || "", what: gb.title ? { name: gb.title, more: 0 } : null,
    image: gb.producer_image_url ?? null, status: groupBuyStatus(gb, now),
    when: at, sortAt: at.getTime(), active,
  };
}

/** @param {any} b @param {Date} now @param {string} today @returns {MyOrderRow} */
function bagRow(b, now, today) {
  const active = b.status === "reserved" && new Date(b.pickup_end) > now;
  // The bag's own page answers 404 for any day but today
  // (rescue_reads.offer_detail), so another day's row opens the business —
  // on purpose also for a bag still running past midnight.
  const href = b.date === today ? `/rescue/${b.offer_id}` : `/producer/${b.producer_id}`;
  return {
    kind: "bag", id: b.id, href, business: b.producer_name, what: null,
    image: b.producer_image_url ?? null,
    status: b.cancelled_by_business ? "cancelled_by_business" : b.status,
    when: b.date,
    sortAt: active ? new Date(b.pickup_start).getTime() : rescueDayNoonMs(b.date),
    active,
  };
}

/**
 * @param {{ orders?: any[], groupBuys?: any[], bags?: any[] }} lists
 * @param {{ now: Date, today: string }} clock `today` is the Israel day, "YYYY-MM-DD"
 * @returns {{ active: MyOrderRow[], past: MyOrderRow[] }}
 */
export function mergeMyOrders(lists, clock) {
  const rows = [
    ...(lists.orders ?? []).map(orderRow),
    ...(lists.groupBuys ?? []).map((gb) => groupBuyRow(gb, clock.now)),
    ...(lists.bags ?? []).map((b) => bagRow(b, clock.now, clock.today)),
  ];
  // id breaks a tie, so two equal times never swap between loads.
  const tie = (/** @type {MyOrderRow} */ a, /** @type {MyOrderRow} */ b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  const active = rows.filter((r) => r.active).sort((a, b) => a.sortAt - b.sortAt || tie(a, b));
  const past = rows.filter((r) => !r.active).sort((a, b) => b.sortAt - a.sortAt || tie(a, b));
  return { active, past };
}
