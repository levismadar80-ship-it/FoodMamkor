// @ts-check
import OrderPreviewClient from "../preview/OrderPreviewClient";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

/**
 * Route:    /producer/dashboard/orders/new
 * Purpose:  The owner adds an order she took by phone, WhatsApp or at the
 *           stall: her business page with the order form, as a buyer gets it,
 *           and the form sends it to her own route, born confirmed.
 * Touches:  nothing itself — the client child reads GET /producers/{id} and
 *           GET /producers/me/order-menu/preview; the sheet posts to
 *           POST /producers/me/product-orders/manual(/quote).
 * Does NOT: exist while ordering is off: the routes answer 404 and the form
 *           shows why (the same missing-step line as the preview).
 * History:  MEH-4200 (creation).
 */

export const metadata = {
  robots: { index: false, follow: false },
};

export default function ManualOrderPage() {
  return <OrderPreviewClient manual />;
}
