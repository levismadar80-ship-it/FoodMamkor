// @ts-check
import PracticeOrderClient from "./PracticeOrderClient";

/**
 * Route:    /producer/dashboard/orders/practice
 * Purpose:  «הזמנת ניסיון»: the order the owner just sent from her own preview,
 *           on her side and on the customer's, to the hand-over.
 * Touches:  nothing itself; the client child posts to
 *           POST /producers/me/product-orders/practice.
 * Does NOT: open without an order: a reload goes back to the form.
 * History:  Refs MEH-3746 (creation).
 */

export const metadata = {
  robots: { index: false, follow: false },
};

export default function PracticeOrderPage() {
  return <PracticeOrderClient />;
}
