// @ts-check
import { Suspense } from "react";

import DaySheetClient from "./DaySheetClient";

/**
 * Route:    /producer/dashboard/orders/day?d=YYYY-MM-DD
 * Purpose:  One order day on one page — what to pack, the pickups by place,
 *           the deliveries in driving order with Waze and a call button —
 *           to work from on the phone or to print.
 * Touches:  nothing itself — the client child reads the accepted orders and
 *           the prep list with the owner's (or staff member's) token.
 * Does NOT: change an order; «נמסר», route planning and customer messages are
 *           out of scope (MEH-4157 plan, stage 3).
 * History:  MEH-4201 (creation; delivery days stage 3b).
 */

export const metadata = {
  robots: { index: false, follow: false },
};

export default function OrderDayPage() {
  // useSearchParams needs a Suspense boundary under Cache Components.
  return (
    <Suspense fallback={null}>
      <DaySheetClient />
    </Suspense>
  );
}
