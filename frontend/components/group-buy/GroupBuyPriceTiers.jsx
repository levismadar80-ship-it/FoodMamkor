// @ts-check
"use client";

/**
 * slk item 2, stage C: the price tiers on a group buy's page. Rows of «from N
 * units in total: price» (Alibaba, Faire), the price reached so far in bold,
 * how many more units unlock the next price, and that the final price is set
 * when joining closes. Once the deadline froze it, only the final price.
 * Renders nothing for a group with no tiers (most groups).
 * Data: GET /group-buys/{id} → price_tiers, current_unit_price, next_tier,
 * final_price_per_unit (backend/app/routers/group_buys.py, MEH-4416/MEH-4426).
 */
import { useTranslations } from "next-intl";
import { isolate } from "@/lib/bidi";
import { formatPrice } from "@/lib/utils";
import Box from "@/components/ui/Box";

/** @param {unknown} value */
const hasValue = (value) => value !== null && value !== undefined;

/** @param {{ gb: any, showNext?: boolean }} props */
export default function GroupBuyPriceTiers({ gb, showNext = true }) {
  const t = useTranslations("group_buys.detail");
  const tiers = Array.isArray(gb.price_tiers) ? gb.price_tiers : [];
  if (tiers.length === 0) return null;
  const unit = isolate(gb.unit || t("unit_fallback"));
  const finalPrice = hasValue(gb.final_price_per_unit) ? Number(gb.final_price_per_unit) : null;
  if (finalPrice !== null) {
    return (
      <p className="mt-3 text-sm font-semibold text-text" data-testid="group-buy-final-price">
        {t("tiers_final_price", { price: formatPrice(finalPrice) })}
      </p>
    );
  }
  const current = hasValue(gb.current_unit_price) ? Number(gb.current_unit_price) : null;
  const next = gb.next_tier;
  return (
    <Box corner="card" className="mt-3 px-3 py-2.5" data-testid="group-buy-tiers">
      <p className="text-sm font-semibold text-text">{t("tiers_title")}</p>
      <ul className="mt-1 space-y-0.5 text-sm">
        {tiers.map((tier) => {
          // One row at most: the server keeps tier prices strictly falling and
          // below the group price (GroupBuyCreate._price_tiers_in_order).
          // Before the group is funded this is still the tier the units reached;
          // the note below says the price is final only at close (intended).
          const reached = current !== null && Number(tier.price) === current;
          return (
            <li
              key={tier.min_units}
              className={reached ? "font-bold text-primary" : "text-fg-muted"}
              data-testid="group-buy-tier"
              data-reached={reached ? "true" : undefined}
            >
              {t("tiers_row", { units: tier.min_units, unit, price: formatPrice(Number(tier.price)) })}
            </li>
          );
        })}
      </ul>
      {showNext && next && next.units_needed > 0 && (
        <p className="mt-1.5 text-sm font-semibold text-gold-deep" data-testid="group-buy-next-tier">
          {t("tiers_next", { n: next.units_needed, unit, price: formatPrice(Number(next.price)) })}
        </p>
      )}
      {/* A closed group (cancelled, failed) never gets a final price. */}
      {showNext && <p className="mt-1.5 text-xs text-fg-muted">{t("tiers_final_note")}</p>}
    </Box>
  );
}
