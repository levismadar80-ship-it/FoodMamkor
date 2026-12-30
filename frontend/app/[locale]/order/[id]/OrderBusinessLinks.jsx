// @ts-check
"use client";

/**
 * Module:   OrderBusinessLinks
 * Purpose:  MEH-3755 — on the buyer's order page: the business's contact
 *           button (the channel it chose), help, and its updates last; and, as OrderNav, Waze / Google Maps for the pickup address, which
 *           the page shows beside the address itself.
 * Touches:  GET /producers/{id} (public; the order carries only the id).
 * Does NOT: show the order itself or the business's name (once, beside the
 *           headline: OrderStatusClient.jsx), or decide which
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
 *           last in the card, OrderBusinessUpdates.jsx); MEH-4467 (OrderNav moved
 *           out of the business block, to the card that names the address).
 */

import { useTranslations } from "next-intl";

import { AddressNavLinks } from "@/components/NavAppGlyphs";
import PrimaryContactButton from "@/components/PrimaryContactButton";
import Card from "@/components/ui/Card";
import { OrderBusinessSchema } from "@/lib/api-responses";
import { addressNavLinks } from "@/lib/nav-links";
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
 *   customerName?: string | null,
 *   day?: string | null,
 *   children?: import("react").ReactNode,
 *   updates?: ((producer: { id: string, name: string, slug?: string | null }) => import("react").ReactNode) | null,
 * }} props
 */
export default function OrderBusinessLinks({ producerId, customerName = null, day = null, updates = null, children = null }) {
  const t = useTranslations("order_status.problem");
  const { data: producer } = useOrderBusiness(producerId);
  if (!producer && !children) return null;
  // The message names her and the order (MEH-4118): the general greeting says
  // «הגעתי דרך מהמקור», and she has already ordered.
  const waMessage = day
    ? t("wa_text", { name: customerName || "", day })
    : t("wa_text_no_day", { name: customerName || "" });
  return (
    <Card data-testid="order-business">
      {/* This order first: write to them, a problem, who the seller is. The
          business's news is about later, so it is last. One button, and under
          it one list of rows that look alike (Sapir 30/12). MEH-3459: the contact button is the business page's own. */}
      {producer && <PrimaryContactButton producer={producer} waMessage={waMessage} quiet />}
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
