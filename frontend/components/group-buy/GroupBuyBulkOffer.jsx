// @ts-check
"use client";

/**
 * slk item 2, «הנחת כמות» part B (MEH-4446): on a group buy's page, one line
 * that tells a big buyer the lower price for a large single order
 * («מזמינים 10 ק"ג או יותר בהזמנה אחת? 9 ליחידה.», with the currency sign). Shown only while
 * joining is open; renders nothing for a group without a quantity discount.
 * Data: GET /group-buys/{id} → bulk_min_units, bulk_price_per_unit (the server
 * hides both once the unit cap fell below the minimum, MEH-4439).
 */
import { useTranslations } from "next-intl";
import { isolate } from "@/lib/bidi";
import { formatPrice } from "@/lib/utils";

/** @param {{ gb: any, joinable: boolean }} props */
export default function GroupBuyBulkOffer({ gb, joinable }) {
  const t = useTranslations("group_buys.detail");
  const units = Number(gb.bulk_min_units);
  const price = Number(gb.bulk_price_per_unit);
  // The price a buyer pays now (frozen, else the tier reached, else the group
  // price): a discount at or above it promises nothing (participant_unit_price).
  const now = Number(gb.final_price_per_unit ?? gb.current_unit_price ?? gb.price_per_unit_group);
  if (!joinable || !(units >= 2) || !(price > 0) || !(price < now)) return null;
  return (
    <p className="mt-2 break-words text-sm font-semibold text-gold-deep" data-testid="group-buy-bulk-offer">
      {t("bulk_offer", { units, unit: isolate(gb.unit || t("unit_fallback")), price: formatPrice(price) })}
    </p>
  );
}
