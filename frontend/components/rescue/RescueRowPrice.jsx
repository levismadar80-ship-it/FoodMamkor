// @ts-check
"use client";
/**
 * Module:   RescueRowPrice
 * Purpose:  The price of one rescue offer in a list row, against what it is
 *           worth. A bag says it in words («שווי…, משלמים…»): its worth
 *           is the business's estimate, and a struck number says «this was the
 *           price», which no bag ever had (MEH-4467). A single item has a real
 *           regular price, so there it is struck.
 * Does NOT: show a worth that is not above the price (worthAgorot decides).
 * Related:  BagRow.jsx and app/[locale]/map/components/MapRescueRow.jsx (both
 *           render this); the business page card and the bag page say
 *           «שווי משוער» beside a larger price.
 *           Guard: __tests__/RescueWorthNotStruck.test.jsx.
 */

import { useTranslations } from "next-intl";

import StruckPrice from "@/components/ui/StruckPrice";
import { shekels, worthAgorot } from "@/lib/rescue";

/**
 * @param {{ offer: any, testId: string, className?: string, priceClass: string }} props
 */
export default function RescueRowPrice({ offer, testId, className = "", priceClass }) {
  const t = useTranslations("rescue.row");
  const price = shekels(offer.price_agorot);
  if (price === null) return null;
  const worth = shekels(worthAgorot(offer));
  const priceText = t("price", { price });
  const worthText = worth === null ? null : t("price", { price: worth });

  if (worthText !== null && !offer.item_name) {
    return (
      <span className={`text-xs text-fg-muted ${className}`} data-testid={`${testId}-worth`}>
        {t.rich("worth_and_price", /** @type {any} */ ({
          worth: <bdi dir="ltr" className="numeric">{worthText}</bdi>,
          price: (
            <bdi dir="ltr" className={`text-base ${priceClass}`} data-testid={`${testId}-price`}>
              {priceText}
            </bdi>
          ),
        }))}
      </span>
    );
  }
  return (
    <span className={`flex items-baseline gap-1.5 ${className}`}>
      {/* aria-hidden: read aloud as two bare prices it says nothing useful. */}
      {worthText !== null && (
        <StruckPrice className="text-xs numeric" testId={`${testId}-worth`}>
          {worthText}
        </StruckPrice>
      )}
      <span dir="ltr" aria-hidden={worthText !== null ? "true" : undefined} className={priceClass} data-testid={`${testId}-price`}>
        {priceText}
      </span>
      {/* MEH-3823: a screen reader hears both numbers with their meaning. */}
      {worthText !== null && (
        <span className="sr-only" data-testid={`${testId}-worth-sr`}>
          {t("worth_and_price", { worth: worthText, price: priceText })}
        </span>
      )}
    </span>
  );
}
