// @ts-check
"use client";

/**
 * Module:   OrderBusinessLinks
 * Purpose:  MEH-3755 — on the buyer's order page: the business's name as a
 *           link to its page, and under it the help the page passes (who to
 *           write to about this order, components/OrderProblemHelp.jsx);
 *           and, as OrderNav, Waze / Google Maps for the pickup address, which
 *           the page shows beside the address itself.
 * Touches:  GET /producers/{id} (public; the order carries only the id).
 * Does NOT: show the order itself (OrderStatusClient.jsx), or decide which
 *           channel a business uses (lib/contact-method.js), or build a nav URL
 *           (lib/nav-links.js). A business whose page cannot be read (a 404 for
 *           a hidden or seeded business, a bad body) shows only what the page
 *           passes as children: help with the order, the seller's details.
 * Related:  components/OrderProblemHelp.jsx (the contact button),
 *           components/NavigateButton.jsx.
 * History:  MEH-3755 (creation); MEH-4111 (useOrderBusiness: the page waits
 *           for this read, so the block is in the first paint, not pushed in);
 *           MEH-2526 (`updates` slot: the order page puts «קבלת עדכונים»
 *           under the row, OrderBusinessUpdates.jsx); MEH-4467 (OrderNav moved
 *           out of the business block, to the card that names the address).
 */

import { Storefront } from "@phosphor-icons/react";

import { Link } from "@/i18n/navigation";
import NavigateButton from "@/components/NavigateButton";
import Card from "@/components/ui/Card";
import { addressNavLinks } from "@/lib/nav-links";
import { producerPath } from "@/lib/producer-path";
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
    <Card className="space-y-3" data-testid="order-business">
      {producer && <OrderBusinessName producer={producer} />}
      {/* Sapir 2/1/2027: the business first, in the one button of this card. */}
      {help}
      {/* MEH-2526: a slot, so this module (which the cart imports for
          useOrderBusiness) does not import the updates button. */}
      {producer && updates ? updates(producer) : null}
      {/* Sapir 29/12: the seller's details belong to the business, not loose
          between two cards. */}
      {children && (
        <div className={producer || help ? "space-y-1 border-t border-border pt-3" : "space-y-1"} data-testid="order-help">{children}</div>
      )}
    </Card>
  );
}

/** @param {{ producer: any }} props */
function OrderBusinessName({ producer }) {
  const href = producerPath(producer);
  if (!href) return <span className="font-semibold text-text">{producer.name}</span>;
  return (
    <Link href={href} className="-mt-2 inline-flex items-center gap-2 min-h-touch font-semibold text-primary hover:underline focus-ring" data-testid="order-business-link">
      <Storefront size={20} aria-hidden="true" />
      {producer.name}
    </Link>
  );
}
