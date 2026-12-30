// @ts-check
"use client";

/**
 * Module:   OrderBusinessLinks
 * Purpose:  MEH-3755 — on the buyer's order page: the business's name as a
 *           link to its page and its contact button (the channel it chose);
 *           and, as OrderNav, Waze / Google Maps for the pickup address, which
 *           the page shows beside the address itself.
 * Touches:  GET /producers/{id} (public; the order carries only the id).
 * Does NOT: show the order itself (OrderStatusClient.jsx), or decide which
 *           channel a business uses (lib/contact-method.js), or build a nav URL
 *           (lib/nav-links.js). A business whose page cannot be read (a 404 for
 *           a hidden or seeded business, a bad body) shows only what the page
 *           passes as children: help with the order, the seller's details.
 * Related:  components/PrimaryContactButton.jsx (the business page's
 *           contact button, rendered here as is),
 *           components/NavAppGlyphs.jsx AddressNavLinks.
 * History:  MEH-3755 (creation); MEH-4111 (useOrderBusiness: the page waits
 *           for this read, so the block is in the first paint, not pushed in);
 *           MEH-2526 (`updates` slot: the order page puts «קבלת עדכונים»
 *           under the row, OrderBusinessUpdates.jsx); MEH-4467 (OrderNav moved
 *           out of the business block, to the card that names the address).
 */

import { Storefront } from "@phosphor-icons/react";

import { Link } from "@/i18n/navigation";
import { AddressNavLinks } from "@/components/NavAppGlyphs";
import PrimaryContactButton from "@/components/PrimaryContactButton";
import Card from "@/components/ui/Card";
import { OrderBusinessSchema } from "@/lib/api-responses-business";
import { addressNavLinks } from "@/lib/nav-links";
import { producerPath } from "@/lib/producer-path";
import { useApi } from "@/lib/use-api";

// Rule 19: a body that does not parse is no business — the block hides.
const parseBusiness = (/** @type {unknown} */ data) => {
  const parsed = OrderBusinessSchema.safeParse(data);
  return parsed.success ? parsed.data : null;
};

/**
 * MEH-4111: the one read of the order's business. OrderStatusClient calls it
 * too, and holds its loader until the read has answered (data or error): the
 * block below arrived ~150px tall after the order had painted and pushed
 * everything under it (CLS 0.129 on /order/<id>). One key, so one request.
 * @param {string | null | undefined} producerId
 */
export function useOrderBusiness(producerId) {
  return useApi(producerId ? `/producers/${producerId}` : null, {
    transform: parseBusiness,
    view: "order-business",
  });
}

/** Waze / Google Maps to the pickup address. @param {{ address?: string | null }} props */
export function OrderNav({ address = null }) {
  const links = address ? addressNavLinks(address) : null;
  return links ? <AddressNavLinks links={links} testId="order-nav" className="" /> : null;
}

/**
 * @param {{
 *   producerId: string,
 *   children?: import("react").ReactNode,
 *   updates?: ((producer: { id: string, name: string, slug?: string | null }) => import("react").ReactNode) | null,
 * }} props
 */
export default function OrderBusinessLinks({ producerId, updates = null, children = null }) {
  const { data: producer } = useOrderBusiness(producerId);
  if (!producer && !children) return null;
  return (
    <Card className="space-y-3" data-testid="order-business">
      {producer && <BusinessRows producer={producer} updates={updates} />}
      {/* Sapir 29/12: help with the order and the seller's details belong to
          the business, not loose between two cards. */}
      {children && (
        <div className={producer ? "space-y-1 border-t border-border pt-3" : "space-y-1"} data-testid="order-help">{children}</div>
      )}
    </Card>
  );
}

/** @param {{ producer: any, updates: any }} props */
function BusinessRows({ producer, updates }) {
  const href = producerPath(producer);
  return (
    <>
      {href ? (
        <Link href={href} className="-mt-2 inline-flex items-center gap-2 min-h-touch font-semibold text-primary hover:underline focus-ring" data-testid="order-business-link">
          <Storefront size={20} aria-hidden="true" />
          {producer.name}
        </Link>
      ) : (
        <span className="font-semibold text-text">{producer.name}</span>
      )}
      {/* MEH-3459: the contact button is the business page's own, not a copy. */}
      <PrimaryContactButton producer={producer} quiet />
      {/* MEH-2526: a slot, so this module (which the cart imports for
          useOrderBusiness) does not import the updates button. */}
      {updates ? updates(producer) : null}
    </>
  );
}
