// @ts-check
/**
 * Module:   bottom-nav-routes
 * Purpose:  Which routes show the phone's bottom bar. One answer for the bar
 *           itself (BottomNav.jsx) and for the header, which leaves the cart
 *           to the bar wherever the bar is drawn (MEH-4821).
 * Does NOT: know the screen width. The bar is md:hidden; callers add that.
 * Related:  lib/producer-route.js, lib/register-route.js (the shared
 *           predicates this one is made of).
 * History:  MEH-4821 (moved out of BottomNav.jsx, where two of them were local)
 */
import { isProducerDetail } from "@/lib/producer-route";
import { isRegisterRoute } from "@/lib/register-route";

/** MEH-2359: /admin has its own mobile nav. @param {string | null | undefined} p */
export const isAdminRoute = (p) => p === "/admin" || (p || "").startsWith("/admin/");

/** MEH-2431: so does the owner dashboard. @param {string | null | undefined} p */
export const isOwnerDashboardRoute = (p) =>
  p === "/producer/dashboard" || (p || "").startsWith("/producer/dashboard/");

/**
 * The private preview of a business page, on either of its links. It draws the
 * same StickyContactBar as the public page, which the bar would cover.
 * @param {string | null | undefined} p
 */
export const isDraftPreview = (p) => /^\/(v|draft-preview)\/[^/]+$/.test(p || "");

/**
 * True where the phone shows the bottom bar.
 * @param {string | null | undefined} pathname locale-stripped pathname
 */
export function hasBottomNav(pathname) {
  return !(
    isProducerDetail(pathname || "") ||
    isDraftPreview(pathname) ||
    isAdminRoute(pathname) ||
    isOwnerDashboardRoute(pathname) ||
    isRegisterRoute(pathname)
  );
}
