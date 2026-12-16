// @ts-check
"use client";

/**
 * Topaz 16/12: the quantity price on a business card in the listing and the
 * search results («מחיר כמות: מ-10 שק בהזמנה אחת, ₪80 ליחידה»), so a
 * restaurant sees it without opening the group's page — the way Shopify B2B
 * shows the volume price beside the product.
 *
 * Data: GET /producers → bulk_offer (offer_supply.attach_bulk_offers), set
 * only while the group's own page would show the same price
 * (GroupBuyBulkOffer.jsx). No offer → renders nothing, so a card without one
 * is unchanged. An exception to MEH-1210 (no prices on discovery cards) that
 * Topaz approved: a quantity price is for a business buyer, not a shopper.
 */
import { Package } from "@phosphor-icons/react";
import { formatPrice } from "@/lib/utils";

/** @param {{ offer?: { min_units: number, unit?: string | null, price_per_unit: string | number } | null, t: (key: string, values?: Record<string, any>) => string }} props */
export default function CardBulkOffer({ offer, t }) {
  const units = Number(offer?.min_units);
  const price = Number(offer?.price_per_unit);
  if (!offer || !(units >= 2) || !(price > 0)) return null;
  return (
    <p className="flex items-start gap-1 text-xs font-semibold text-gold-deep" data-testid="card-bulk-offer">
      <Package size={14} className="shrink-0 mt-[1px]" aria-hidden="true" />
      <span className="min-w-0">
        {t("producer.card.bulk_offer", {
          units,
          unit: offer.unit || t("producer.card.bulk_unit_fallback"),
          price: formatPrice(price),
        })}
      </span>
    </p>
  );
}
