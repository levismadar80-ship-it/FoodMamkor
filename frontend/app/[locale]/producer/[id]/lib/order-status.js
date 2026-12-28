// @ts-check
/**
 * Module:   order-status
 * Purpose:  Pure mapper + formatters behind the producer page's SINGLE status
 *           element — resolves which of the five precedence branches wins and
 *           formats the Israel-local day/time the copy interpolates.
 * Does NOT: derive the order window itself (that is lib/order-window-status.js) and
 *           does not render — ProducerHeader.jsx owns the markup.
 * Related:  components/ProducerHeader.jsx, components/ProducerCard.jsx (status + label),
 *           lib/producer-format.js (sibling pure helper for this page).
 * History:  MEH-1546 — extracted from ProducerHeader so the mapper is unit
 *           testable: importing the component pulls next-intl → next/navigation
 *           into vitest, which does not resolve under this config.
 *           MEH-2383 — `israelTime` / `israelDayKey` derive from
 *           lib/order-window-status.js `israelNowParts` instead of carrying a second
 *           private Asia/Jerusalem formatter (israel-clock-guard.sh).
 *           MEH-3961 — `takesSiteOrders`: the pre-order branch.
 */

import { DAY_KEYS } from "@/lib/hours";
import { israelNowParts } from "@/lib/order-window-status";
import { humanTime } from "@/lib/time-format";

const pad2 = (n) => String(n).padStart(2, "0");

/**
 * Israel-local "HH:MM" for a Date — zero-padded, the stored/transported shape
 * (lib/time-format.js `humanTime` strips the pad at render). Midnight is
 * "00:MM": `israelNowParts` already folds the "24" some ICU builds emit.
 */
export function israelTime(date) {
  const { minutes } = israelNowParts(date);
  return `${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}`;
}

/**
 * Israel-local weekday key (sun…sat) for a Date — indexes opening_hours.weekdays.
 * Returns null if the ICU abbreviation matches nothing, so a caller can fall
 * back instead of interpolating `weekdays.undefined` into a message lookup.
 * Mirrors the `if (dayIndex < 0) return null` guard in order-window-status.js.
 */
export function israelDayKey(date) {
  const { dayIndex } = israelNowParts(date);
  return dayIndex < 0 ? null : DAY_KEYS[dayIndex];
}

/**
 * Resolve the single status element. First match wins (MEH-1546):
 *   1 vacation            → gold-deep, copy unchanged
 *   1b opening soon       → gold-deep, «נפתח ב־{date}» (MEH-4571): the business
 *                           has not opened, so its order hours say nothing yet.
 *                           `openingDate` is the formatted date, or null.
 *   (2 full/full_this_week → muted — REMOVED, MEH-2759: pause-only states)
 *   3 order window closed → muted, "orders closed now · reopening {day} at {time}"
 *     3a …and the business takes orders on the site → muted, "pre-order ·
 *        taking orders again {day} at {time}" (MEH-3961)
 *   4 order window open   → primary, "open for orders · until {time}"
 *   5 no order window     → null: NOTHING renders (MEH-4052, Sapir 30/11). The
 *                           always-open default «מקבל הזמנות» told the customer
 *                           nothing; Wolt / Google Maps show a status only when
 *                           it carries information (closed, closes at, away).
 *
 * Why this is a mapper and not a second line: ProducerHeader already owned a
 * 3-state ORDER status derived from availability_state. A second, window-derived
 * line would be a factual CONTRADICTION, not merely a second green — a producer
 * with availability_state=available and a window that closed at 14:00 would
 * assert both "open for orders" and "orders closed now" on the same page at
 * 16:00.
 *
 * `orderStatus` is computed from useNow (lib/use-israel-today.js): the page's
 * render moment on the server and while hydrating, the visitor's clock after.
 * Both renders agree, so there is no hydration mismatch on a time-derived
 * value (MEH-1531), and the line is in the server HTML (MEH-4452 follow-up;
 * the reserved slot that waited for mount is gone).
 *
 * `closing_soon` is deliberately NOT a visual state: the helper still returns
 * it, and it maps to branch 4. The "until {time}" suffix carries the cutoff
 * honestly — no urgency styling, no countdown.
 */
export function resolveHeaderStatus({ isVacation, orderStatus, takesSiteOrders = false, openingDate = null }) {
  if (isVacation) {
    return { branch: "vacation", tone: "text-gold-deep", testid: "status-vacation" };
  }
  if (openingDate) {
    return { branch: "opening_soon", tone: "text-gold-deep", testid: "status-opening-soon", openingDate };
  }
  if (orderStatus?.state === "closed") {
    // A window object whose every day is unusable (close <= open on all of
    // them) yields nextChange=null — order-window-status.js's last return. The backend
    // validator blocks that shape on write, but a hand-edited or legacy row
    // could carry it, and the "reopening {day} at {time}" copy would then
    // format null as the epoch (rendering a bogus Thursday 02:00). With no
    // reopening time to state, degrade to the plain closed copy rather than
    // inventing one.
    // MEH-3961: a business that takes orders on the site still takes them
    // while its order hours are closed — the order form builds its slots from
    // the delivery windows, not from `order_window` (MEH-3792 keeps the two
    // apart on purpose). «ההזמנות סגורות עכשיו» beside an open «להזמנה»
    // button was a contradiction; Wolt shows «הזמנה מראש» in that state.
    // Muted like the closed branch: the order hours ARE closed.
    if (takesSiteOrders) {
      return orderStatus.nextChange
        ? {
            branch: "preorder",
            tone: "text-muted",
            testid: "status-preorder",
            nextChange: orderStatus.nextChange,
          }
        : { branch: "preorder_no_time", tone: "text-muted", testid: "status-preorder" };
    }
    if (!orderStatus.nextChange) {
      return { branch: "closed", tone: "text-muted", testid: "status-closed" };
    }
    return {
      branch: "orders_closed",
      tone: "text-muted",
      testid: "status-orders-closed",
      nextChange: orderStatus.nextChange,
    };
  }
  if (orderStatus?.state === "open" || orderStatus?.state === "closing_soon") {
    return {
      branch: "orders_open",
      tone: "text-primary",
      testid: "status-open",
      nextChange: orderStatus.nextChange,
    };
  }
  return null;
}

/**
 * The copy of every non-vacation branch, so the business page header and the
 * business card say the same words (09/12, Sapir's decision card: a card with
 * order hours always shows a line, open or closed). Vacation stays with the
 * header, which owns the vacation date; this returns null for it.
 * `t` is a next-intl translator.
 */
export function orderStatusLabel(status, t, { compact = false } = {}) {
  if (!status) return null;
  const withDay = (key, fallbackKey) => {
    const dayKey = israelDayKey(status.nextChange);
    return dayKey
      ? t(key, {
          day: t(`opening_hours.weekdays.${dayKey}`),
          time: humanTime(israelTime(status.nextChange)),
        })
      : t(fallbackKey);
  };
  switch (status.branch) {
    case "opening_soon": // MEH-4571
      return t("producer.detail.header.status.opening_soon", { date: status.openingDate });
    case "closed":
      return t("producer.detail.header.status.closed");
    // The mapper guarantees nextChange is a Date on these two. The dayKey
    // fallback covers an ICU abbreviation we don't recognise: better the plain
    // copy than `weekdays.undefined`.
    // `compact` (the business card, 10/12): same branch, shorter words. In a
    // 2-column grid at 390 the full strings took 3 lines; Google Maps and
    // Wolt list items say «opens Fri 6:30» / «pre-order» and leave the rest
    // to the page. The header keeps the full sentence.
    case "orders_closed":
      return compact
        ? withDay("producer.detail.header.status.orders_closed_short", "producer.detail.header.status.closed")
        : withDay("producer.detail.header.status.orders_closed", "producer.detail.header.status.closed");
    case "preorder":
      return compact
        ? t("producer.detail.header.status.preorder_no_time")
        : withDay("producer.detail.header.status.preorder", "producer.detail.header.status.preorder_no_time");
    case "preorder_no_time":
      return t("producer.detail.header.status.preorder_no_time");
    case "orders_open":
      return t("producer.detail.header.status.orders_open", {
        time: humanTime(israelTime(status.nextChange)),
      });
    default:
      return null;
  }
}

/**
 * MEH-2596: text colour for the status TAG (dot + 10% tint of the text
 * colour). A colour loses contrast on its own tint, so the grey states take
 * the darker `fg-muted` and green takes `primary-dark`; gold-deep passes as it
 * is (docs/DESIGN.md «Contrast targets»).
 */
export function statusTagTone(tone) {
  if (tone === "text-muted") return "text-fg-muted";
  return tone === "text-primary" ? "text-primary-dark" : tone;
}
