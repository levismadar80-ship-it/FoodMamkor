// @ts-check
/**
 * Module:   order-staff
 * Purpose:  Who is order staff of a business (`/auth/me` staff_of) and not
 *           its owner — one predicate for the tab bar and for the links that
 *           lead outside the orders tab.
 * Touches:  nothing.
 * Related:  app/[locale]/producer/dashboard/DashboardLayoutClient.jsx,
 *           components/dashboard/orders/OrderPrepList.jsx
 * History:  MEH-3526 (the rule, in the layout); MEH-4462 (moved here so the
 *           prep list hides the owner-only group-buy and bag links)
 */

/** @param {any} user */
export function isOrderStaff(user) {
  return !!user && user.role !== "producer" && !!user.staff_of;
}
