// @ts-check
"use client";

/**
 * Module:   OrderBusinessLinks
 * Purpose:  MEH-3755 — on the buyer's order page: the business's name as a
 *           link to its page, its contact button (the channel it chose), and
 *           Waze / Google Maps for the pickup address.
 * Touches:  GET /producers/{id} (public; the order carries only the id).
 * Does NOT: show the order itself (OrderStatusClient.jsx), or decide which
 *           channel a business uses (lib/contact-method.js), or build a nav URL
 *           (lib/nav-links.js). A business whose page cannot be read (a 404 for
 *           a hidden or seeded business, a bad body) shows nothing here; the
 *           rest of the order page is unchanged.
 * Related:  components/PrimaryContactButton.jsx (the business page's
 *           contact button, rendered here as is),
 *           components/NavAppGlyphs.jsx AddressNavLinks.
 * History:  MEH-3755 (creation); MEH-4111 (useOrderBusiness: the page waits
 *           for this read, so the block is in the first paint, not pushed in);
 *           MEH-2526 (`updates` slot: the order page puts «קבלת עדכונים»
 *           under the row, OrderBusinessUpdates.jsx).
 */

import { Storefront } from "@phosphor-icons/react";

import { Link } from "@/i18n/navigation";
import { AddressNavLinks } from "@/components/NavAppGlyphs";
import PrimaryContactButton from "@/components/PrimaryContactButton";
import { OrderBusinessSchema } from "@/lib/api-responses";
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

/**
 * @param {{
 *   producerId: string,
 *   pickupAddress?: string | null,
 *   updates?: ((producer: { id: string, name: string, slug?: string | null }) => import("react").ReactNode) | null,
 * }} props
 */
export default function OrderBusinessLinks({ producerId, pickupAddress = null, updates = null }) {
  const { data: producer } = useOrderBusiness(producerId);
  const navLinks = pickupAddress ? addressNavLinks(pickupAddress) : null;
  const nav = navLinks ? <AddressNavLinks links={navLinks} testId="order-nav" /> : null;
  if (!producer) return nav;
  const href = producerPath(producer);
  return (
    <div className="rounded-lg border border-border bg-surface" data-testid="order-business">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        {href ? (
          <Link href={href} className="inline-flex items-center gap-2 min-h-touch font-semibold text-primary hover:underline focus-ring" data-testid="order-business-link">
            <Storefront size={20} aria-hidden="true" />
            {producer.name}
          </Link>
        ) : (
          <span className="font-semibold text-text">{producer.name}</span>
        )}
        {/* MEH-3459: the contact button is the business page's own, not a copy. */}
        <PrimaryContactButton producer={producer} />
      </div>
      {/* MEH-2526: a slot, so this module (which the cart imports for
          useOrderBusiness) does not import the updates button. */}
      {updates ? updates(producer) : null}
      {nav}
    </div>
  );
}
