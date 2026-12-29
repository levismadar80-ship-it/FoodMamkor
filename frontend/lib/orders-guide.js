// @ts-check
/**
 * Module:   orders-guide
 * Purpose:  The address of the «איך מקבלים הזמנות» page (MEH-3981) and the
 *           numbers its copy states, so the page and its entry points share
 *           one place.
 * Does NOT: decide any of these numbers. Each is the backend's, named below;
 *           OrdersGuidePage.test.jsx fails when one drifts.
 * History:  MEH-3981 (creation, 2026-11-27).
 */

import SHARED from "@/lib/server-constants.json";

export const ORDERS_GUIDE_PATH = "/join/orders";

export const ORDERS_GUIDE_NUMBERS = Object.freeze({
  // backend/app/services/product_order_outbox.py REMIND_BUSINESS_AFTER_HOURS
  remindHours: SHARED.order_remind_business_after_hours,
  // backend/app/services/product_order_outbox.py ANSWER_HOURS
  answerHours: SHARED.order_answer_hours,
  // backend/app/services/product_order_custom.py CUSTOM_ANSWER_WINDOW (MEH-4574)
  customAnswerHours: SHARED.order_custom_answer_hours,
  // backend/app/limits.py MAX_STAFF
  maxStaff: SHARED.max_staff,
  // MEH-4320 — product_order_outbox.py DAY_BEFORE_MIN_NOTICE (in hours)
  dayBeforeHours: SHARED.order_day_before_min_notice_hours,
  // MEH-4320 — product_order_no_show.py NO_SHOW_LIMIT / NO_SHOW_WINDOW
  noShowLimit: SHARED.order_no_show_limit,
  noShowDays: SHARED.order_no_show_window_days,
});
