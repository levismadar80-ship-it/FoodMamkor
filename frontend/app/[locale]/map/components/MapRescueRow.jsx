// @ts-check
/**
 * Module:   MapRescueRow
 * Purpose:  The business's surprise bag today, as one row under the business
 *           picked on the map: «סל הפתעה», the pickup window and the price,
 *           linking to the bag's own page, where it is reserved (MEH-3824).
 *           No badge on the pin (Sapir 25/11): bags are one offer among
 *           several on the site, so the map does not single them out.
 * Does NOT: fetch. The bag rides the producer list the map already loads
 *           (`rescue_today`, set by the server's attach_rescue_today), so the
 *           map adds no request (the per-IP limits, testing.md MEH-2972).
 *           Does not reserve: the bag page owns reserve / cancel.
 * Related:  frontend/lib/rescue.js (rescueToday — both flag halves);
 *           frontend/components/rescue/BagRow.jsx (the list row: same price and
 *           worth reading).
 */
import Box from "@/components/ui/Box";
import { useTranslations } from "next-intl";
import { ShoppingBagOpen, CaretRight } from "@phosphor-icons/react";

import { Link } from "@/i18n/navigation";
import { pickupEnds, rescueToday } from "@/lib/rescue";
import { rescueOfferPath } from "@/lib/producer-path";
import RescueRowPrice from "@/components/rescue/RescueRowPrice";

/** @param {{ producer: { rescue_today?: object|null } | null }} props */
export default function MapRescueRow({ producer }) {
  const t = useTranslations("rescue");
  const bag = rescueToday(producer);
  if (!bag) return null;

  const ends = pickupEnds(bag);
  const href = rescueOfferPath({ id: bag.offer_id });
  if (!href) return null;

  return (
    <Box as={Link} press tone="green"
      href={href}
      data-testid="map-rescue-row"
      className="mt-1.5 flex items-center gap-2 px-3 py-2 text-text"
    >
      <ShoppingBagOpen size={18} weight="regular" aria-hidden="true" className="shrink-0 text-primary" />
      <span className="flex min-w-0 flex-1 flex-col">
        {/* MEH-4421: a single item is named by itself, not «סל הפתעה». */}
        <span className="text-sm font-bold leading-5 truncate own-direction">{bag.item_name || t("section.title")}</span>
        {ends && (
          <span className="text-xs leading-4 text-fg-muted" data-testid="map-rescue-row-window">
            {t("section.pickup_today", ends)}
          </span>
        )}
      </span>
      <RescueRowPrice offer={bag} testId="map-rescue-row" className="shrink-0" priceClass="font-semibold text-text numeric" />
      <CaretRight size={16} weight="regular" aria-hidden="true" className="shrink-0 text-fg-muted rtl:rotate-180" />
    </Box>
  );
}
