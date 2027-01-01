// @ts-check
/**
 * Module:   HowToGetLine
 * Purpose:  How the goods reach the buyer («משלוח», «איסוף עצמי»…), among the
 *           facts under the business's name: with no clock line there (a
 *           business that takes no orders on the site), it is the first thing
 *           a buyer asks. The same words and signs as the business's card in a
 *           list (lib/fulfillment-tags.js).
 * Does NOT: price a delivery or name its area; the delivery section does.
 * Related:  components/CardFulfillmentLine.jsx, ContactCard.jsx (HandoverLine)
 * History:  MEH-4467 (creation, Sapir 28/12)
 */
import { visitsByArrangement } from "@/lib/availability";
import { CalendarBlank, Storefront } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { fulfillmentTags } from "@/lib/fulfillment-tags";

/** @type {Record<string, import("@phosphor-icons/react").Icon>} */
const NEUTRAL_ICON = { arranged: CalendarBlank, partner_stores: Storefront };

/** @param {{ producer: any }} props */
export default function HowToGetLine({ producer: p }) {
  const t = useTranslations("map.producer_card");
  const tags = fulfillmentTags(
    {
      delivers: Boolean(p.delivers),
      offersPickup: Boolean(p.offers_pickup),
      storeWithHours: Boolean(p.sells_on_site),
      byArrangement: visitsByArrangement(p),
      partnerStores: p.partner_stores?.length > 0,
      nationwide: Boolean(p.delivery_nationwide),
    },
    t,
  );
  if (tags.length === 0) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted" data-testid="how-to-get">
      {tags.map((tag) => {
        const Icon = tag.Icon || NEUTRAL_ICON[tag.key];
        return (
          <span key={tag.key} className="inline-flex items-center gap-1">
            {Icon && <Icon size={14} aria-hidden="true" className="shrink-0" />}
            {tag.label}
          </span>
        );
      })}
    </p>
  );
}
