// @ts-check
"use client";

/**
 * Module:   OrderBusinessLinks
 * Purpose:  MEH-3755 — on the buyer's order page: the help the page passes
 *           (who to write to about this order, components/OrderProblemHelp.jsx),
 *           and its updates last; and, as OrderNav, Waze / Google Maps for the pickup address, which
 *           the page shows beside the address itself.
 * Touches:  GET /producers/{id} (public; the order carries only the id).
 * Does NOT: show the order itself or the business's name (once, beside the
 *           headline: OrderStatusClient.jsx), or decide which
 *           channel a business uses (lib/contact-method.js), or build a nav URL
 *           (lib/nav-links.js). A business whose page cannot be read (a 404 for
 *           a hidden or seeded business, a bad body) shows only what the page
 *           passes as children: help with the order, the seller's details.
 * Related:  components/OrderProblemHelp.jsx (the contact button is there),
 *           components/NavigateButton.jsx.
 * History:  MEH-3755 (creation); MEH-4111 (useOrderBusiness: the page waits
 *           for this read, so the block is in the first paint, not pushed in);
 *           MEH-2526 (`updates` slot: the order page puts «קבלת עדכונים»
 *           last in the card, OrderBusinessUpdates.jsx); MEH-4467 (OrderNav moved
 *           out of the business block, to the card that names the address).
 */

import NavigateButton from "@/components/NavigateButton";
import Card from "@/components/ui/Card";
import { addressNavLinks } from "@/lib/nav-links";
import { useOrderBusiness } from "@/lib/use-order-business";

export { useOrderBusiness };

/** «ניווט» to the pickup address. @param {{ address?: string | null }} props */
export function OrderNav({ address = null }) {
  const links = address ? addressNavLinks(address) : null;
  return <NavigateButton links={links} testId="order-nav" className="w-full sm:w-auto" />;
}

/**
 * @param {{
 *   producerId: string,
 *   help?: import("react").ReactNode,
 *   children?: import("react").ReactNode,
 *   updates?: ((producer: { id: string, name: string, slug?: string | null }) => import("react").ReactNode) | null,
 * }} props
 */
export default function OrderBusinessLinks({ producerId, help = null, updates = null, children = null }) {
  const { data: producer } = useOrderBusiness(producerId);
  if (!producer && !help && !children) return null;
  return (
    <Card data-testid="order-business">
      {/* This order first: write to them, a problem, who the seller is. The
          business's news is about later, so it is last. One button, and under
          it one list of rows that look alike (Sapir 30/12). */}
      {help}
      {/* MEH-2526: a slot, so this module (which the cart imports for
          useOrderBusiness) does not import the updates button. */}
      {(children || (producer && updates)) && (
        <div className="divide-y divide-border [&:not(:first-child)]:mt-2 -mb-2" data-testid="order-business-rows">
          {children}
          {producer && updates && updates(producer)}
        </div>
      )}
    </Card>
  );
}
