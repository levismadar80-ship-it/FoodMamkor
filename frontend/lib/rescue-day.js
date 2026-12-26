// @ts-check
/**
 * Module:   rescue-day
 * Purpose:  What the owner's surprise bags screen shows now, worked out once
 *           from the three lists it reads: today's cards (one per bag, with
 *           its orders), whether there is still anything to hand over, what
 *           was not collected, and tomorrow by pickup point.
 * Does NOT: fetch, or hold any copy. RescueTab reads and acts; its cards draw.
 * Related:  components/dashboard/RescueTab.jsx · lib/rescue.js (`bagDay`,
 *           `routinePlan`) · backend/app/services/rescue_schedule.py
 *           (`_has_offer`: any bag at a point stops the routine's own bag)
 * History:  MEH-4480 (creation). `tomorrowOf` and `tomorrowRows` came from
 *           RescueScheduleStrip.jsx (MEH-3703), which this screen replaced.
 */
import { israelToday } from "@/lib/israel-date";
import { bagDay, DAY_MS, israelTime, routinePlan } from "@/lib/rescue";

/** Tomorrow on the Israel clock, and its mask bit (Sunday = 1). @param {string} today */
export function tomorrowOf(today) {
  const next = new Date(Date.parse(`${today}T12:00:00Z`) + DAY_MS);
  // Noon UTC is the same calendar day in Israel, so israelToday reads it right.
  return { day: israelToday(next), bit: 1 << next.getUTCDay() };
}

/**
 * The points whose routine will put up tomorrow's bag: running, able to
 * publish (the server's `publishing`), tomorrow is one of its days and its bag
 * was not cancelled. A skipped tomorrow still shows, so the skip can be taken
 * back.
 * @param {any[]} rows @param {string} today
 */
function tomorrowRows(rows, today) {
  const { day, bit } = tomorrowOf(today);
  return rows
    .filter(
      (r) =>
        r.publishing &&
        r.schedule &&
        !r.schedule.paused &&
        (r.schedule.weekdays & bit) !== 0 &&
        !(r.closed_days || []).includes(day),
    )
    .map((r) => ({ ...r, skipped: (r.schedule.skip_dates || []).includes(day) }));
}

// Orders still waiting at the counter first, cancelled ones last; the server
// order is kept inside each group.
/** @type {Record<string, number>} */
const ORDER_RANK = { reserved: 0, handed: 1, no_show: 2, cancelled: 3 };
const LAST_RANK = 9;
/** @param {any[]} rows */
const byRank = (rows) => [...rows].sort((a, b) => (ORDER_RANK[a.status] ?? LAST_RANK) - (ORDER_RANK[b.status] ?? LAST_RANK));

/** @param {any[]} rows @param {string} status */
const countOf = (rows, status) => rows.filter((o) => o.status === status).length;
/** @param {any[]} rows @param {(row: any) => number} pick */
const sum = (rows, pick) => rows.reduce((n, row) => n + pick(row), 0);
/** @param {{ pickup_end: string }} row @param {number} now */
const ended = (row, now) => new Date(row.pickup_end).getTime() <= now;

/**
 * One card per bag. An order whose bag is not in the list still gets a card:
 * a staff member reads the orders and is refused the bags. When the orders
 * were not read, no card says it has none (`ordersRead`) and none can be
 * cancelled: the question could not say who is affected.
 * @param {any[]} offers @param {any[] | null} read @param {number} now
 */
function cardsOf(offers, read, now) {
  const orders = read ?? [];
  const cards = offers.map((offer) => ({ id: String(offer.id), offer, orders: orders.filter((o) => String(o.offer_id) === String(offer.id)) }));
  const known = new Set(cards.map((c) => c.id));
  for (const order of orders) {
    const id = String(order.offer_id);
    if (known.has(id)) continue;
    known.add(id);
    cards.push({ id, offer: null, orders: orders.filter((o) => String(o.offer_id) === id) });
  }
  return cards
    // A cancelled bag stays only while a customer may still come with its code.
    .filter((c) => c.orders.length > 0 || c.offer?.status === "active")
    .map((c) => {
      const window = c.offer ?? c.orders[0];
      const closed = ended(window, now);
      return {
        ...c,
        orders: byRank(c.orders),
        pickup_start: window.pickup_start,
        pickup_end: window.pickup_end,
        closed,
        // The server refuses a cancel after pickup_end: by then every bag was
        // collected or not.
        cancellable: read !== null && c.offer?.status === "active" && !closed,
        ordersRead: read !== null,
      };
    });
}

/** @param {any} offer */
const isBag = (offer) => !offer.item_name;

/**
 * A bag the routine would have put up. One published by hand with other
 * hours, price or quantity is the business's own: cancelling it is «לבטל את
 * הסל», not skipping the routine's day.
 * @param {any} offer @param {any} point
 */
const isRoutineBag = (offer, point) =>
  offer.qty_total === point.plan.qty &&
  offer.price_agorot === point.routine.schedule.price_agorot &&
  israelTime(offer.pickup_start) === point.plan.pickup_start &&
  israelTime(offer.pickup_end) === point.plan.pickup_end;

/**
 * Tomorrow by pickup point: the bags already up, and the routine's own when it
 * is still to come. The server puts none up beside an existing bag, so a point
 * is never counted twice.
 * @param {{ offers: any[], orders: any[] | null, schedules: any[], now: number, today: string }} input
 */
function tomorrowPoints({ offers, orders, schedules, now, today }) {
  const { bit } = tomorrowOf(today);
  /** @type {Map<string, any>} */
  const points = new Map();
  const at = (/** @type {any} */ id) => {
    const key = String(id ?? "");
    if (!points.has(key)) points.set(key, { id: key, routine: null, plan: null, skipped: false, cards: [] });
    return points.get(key);
  };
  for (const row of tomorrowRows(schedules, today)) {
    Object.assign(at(row.producer_location_id), { routine: row, plan: routinePlan(row.schedule, bit), skipped: row.skipped });
  }
  for (const card of cardsOf(offers, orders, now)) at(card.offer?.producer_location_id).cards.push(card);
  return [...points.values()].map((p) => {
    const live = p.cards.filter((/** @type {any} */ c) => c.offer?.status === "active").map((/** @type {any} */ c) => c.offer);
    const bags = live.filter(isBag);
    const planned = p.plan && !p.skipped && bags.length === 0;
    return {
      ...p,
      planned,
      // «לדלג על מחר» is offered only where it is the routine's day it skips.
      byHand: p.routine !== null && bags.some((/** @type {any} */ o) => !isRoutineBag(o, p)),
      bags: planned ? p.plan.qty : sum(bags, (o) => Number(o.qty_total) || 0),
      items: live.length - bags.length,
      reserved: sum(p.cards.flatMap((/** @type {any} */ c) => c.orders).filter((/** @type {any} */ o) => o.status === "reserved"), (o) => Number(o.qty) || 0),
    };
  });
}

/**
 * @param {{ offers: any[] | null, orders: any[] | null, schedules: any[] | null, now: number, today: string }} input
 *   null = that list was not read (still loading, refused or failed).
 */
export function rescueDay({ offers, orders, schedules, now, today }) {
  const on = (/** @type {any[] | null} */ rows, /** @type {string} */ day) => (rows ?? []).filter((r) => bagDay(r.date, today) === day);
  // MEH-3180: a past bag nobody marked. The server lists it only once unmarked
  // bags are counted. A bag still in the list only passed midnight on an open
  // screen, and stays where it was until the next read.
  const listed = new Set((offers ?? []).map((o) => String(o.id)));
  const past = (/** @type {any} */ o) => o.status === "reserved" && typeof o.date === "string" && o.date < today && !listed.has(String(o.offer_id));
  const todayOrders = on(orders, "today").filter((o) => !past(o));
  const ifRead = (/** @type {any[]} */ rows) => (orders === null ? null : rows);
  const cards = cardsOf(on(offers, "today"), ifRead(todayOrders), now);
  const points = tomorrowPoints({ offers: on(offers, "tomorrow"), orders: ifRead(on(orders, "tomorrow")), schedules: schedules ?? [], now, today });
  const out = points.filter((p) => p.bags > 0 || p.items > 0);
  const leftovers = (offers ?? []).filter((o) => Number(o.leftover) > 0);
  return {
    cards,
    // Newest last: the server's order.
    earlier: cardsOf([], (orders ?? []).filter(past), now).map((c) => ({ ...c, date: c.orders[0].date })),
    ordersRead: orders !== null,
    counters: { reserved: countOf(todayOrders, "reserved"), handed: countOf(todayOrders, "handed"), no_show: countOf(todayOrders, "no_show") },
    // Someone may still come with a code: an open order, or a window that is
    // not over.
    handingOver: cards.some((c) => c.cancellable || c.orders.some((o) => o.status === "reserved")),
    leftovers,
    leftoverTotal: sum(leftovers, (o) => Number(o.leftover)),
    donatedTotal: sum(leftovers, (o) => Number(o.qty_donated || 0)),
    // How many of today's windows are over: when it grows, the server has a
    // new leftover count to give.
    endedToday: on(offers, "today").filter((o) => ended(o, now)).length,
    tomorrow: {
      points,
      ordersRead: orders !== null,
      open: out.length,
      bags: sum(points, (p) => p.bags),
      items: sum(points, (p) => p.items),
      reserved: sum(points, (p) => p.reserved),
    },
    // Nothing is out: publishing is the only thing to do here. A list that was
    // not read is never «nothing».
    quiet: orders !== null && offers !== null && cards.length === 0 && out.length === 0,
  };
}
