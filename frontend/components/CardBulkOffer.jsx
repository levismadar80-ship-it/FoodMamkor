// @ts-check
"use client";

/**
 * MEH-4698 (Topaz 16/12): the quantity price on a business card in the listing and the
 * search results («הנחת כמות על קמח מלא: מ-10 שק בהזמנה אחת, 80 ליחידה» with the
 * currency sign from formatPrice, the
 * site's one name for it, as in the owner's form), so a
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

/** offer: GET /producers `bulk_offer` ({ min_units, product_name, unit, price_per_unit }), loosely typed on ProducerSummary.
 * @param {{ offer?: any, t: (key: string, values?: Record<string, any>) => string }} props */
export default function CardBulkOffer({ offer, t }) {
  const units = Number(offer?.min_units);
  const price = Number(offer?.price_per_unit);
  if (!offer || !(units >= 2) || !(price > 0)) return null;
  return (
    <p className="flex items-start gap-1 text-xs font-semibold text-gold-deep" data-testid="card-bulk-offer">
      <Package size={14} className="shrink-0 mt-[1px]" aria-hidden="true" />
      <span className="min-w-0 break-words">
        {t(offer.product_name ? "producer.card.bulk_offer" : "producer.card.bulk_offer_no_product", {
          product: offer.product_name || "",
          units,
          unit: offer.unit || t("producer.card.bulk_unit_fallback"),
          // docs/audits/meh999-feature-matrix.md: a price on a card is
          // direction-isolated inside the Hebrew sentence (FSI … PDI, the
          // text form of <bdi>; t() takes strings only).
          price: `\u2068${formatPrice(price)}\u2069`,
        })}
      </span>
    </p>
  );
}
