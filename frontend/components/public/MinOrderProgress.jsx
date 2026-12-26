// @ts-check
"use client";
/**
 * Module:   MinOrderProgress
 * Purpose:  How close the cart is to the business's minimum order, or (in the
 *           order sheet, MEH-4857) to its free delivery: the words
 *           (how much is missing, or that the minimum is reached) over a thin
 *           bar that fills with every product (Wolt and Shopify themes show
 *           the same bar).
 * Does NOT: stop an order below the minimum (the server does, in words the
 *           order sheet shows), or draw anything for a business without a
 *           minimum or, unless `reachedAlways`, a cart already at it when it opened.
 * Related:  components/public/OrderBar.jsx (business page),
 *           app/[locale]/cart/CartBusinessCard.jsx (/cart)
 * History:  Sapir 23/12/2026, thread «Improve site design by Emil's skill»
 *           (chosen from a clickable demo). MEH-4857: also the bar towards
 *           free delivery in the order sheet (OrderSheetSummary.jsx).
 */

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

// Long enough to read «reached», then the bar gives the page its room back.
const REACHED_MS = 2500;

/**
 * @param {{
 *   total: number,
 *   minimum: number | null | undefined,
 *   shortText: string,
 *   reachedText?: string,
 *   reachedAlways?: boolean,
 *   leaves?: boolean,
 *   className?: string,
 *   testId?: string,
 * }} props sums in agorot. `leaves`: over a page (the order bar) it goes away
 * once the minimum was reached; inside /cart it stays, so nothing moves.
 * MEH-4857: `reachedText` / `testId` let the order sheet draw the same bar
 * towards free delivery («הגעתם למשלוח חינם»); `reachedAlways` says it also
 * when the sum was already past it (the sheet re-mounts this on every quote),
 * and leaves the announcing to the sheet's own live region around it.
 */
export default function MinOrderProgress({ total, minimum, shortText, reachedText, reachedAlways = false, leaves = false, className = "", testId = "min-order" }) {
  const t = useTranslations("producer.detail.order_cart");
  const short = Boolean(minimum) && total < Number(minimum);
  const [wasShort, setWasShort] = useState(short);
  if (short && !wasShort) setWasShort(true);
  const reached = Boolean(minimum) && !short && (wasShort || reachedAlways);
  useEffect(() => {
    if (!leaves || !reached) return undefined;
    const timer = setTimeout(() => setWasShort(false), REACHED_MS);
    return () => clearTimeout(timer);
  }, [leaves, reached]);
  if (!short && !reached) return null;
  const share = reached ? 1 : total / Number(minimum);
  return (
    <div className={className} data-testid={testId} data-reached={reached ? "" : undefined}>
      {short && <p className="text-sm text-text" data-testid="cart-min-short">{shortText}</p>}
      {/* Always here, so a screen reader is told once, when the words arrive. */}
      <p role={reachedAlways ? undefined : "status"} className="text-sm font-medium text-primary">{reached ? (reachedText ?? t("min_reached")) : ""}</p>
      <span aria-hidden="true" className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-border">
        <span
          className="block h-full origin-right ltr:origin-left rounded-full bg-primary motion-safe:transition-transform motion-safe:duration-300 motion-safe:ease-out"
          style={{ transform: `scaleX(${share})` }}
          data-testid="min-order-fill"
        />
      </span>
    </div>
  );
}
