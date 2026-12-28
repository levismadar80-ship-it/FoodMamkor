// @ts-check
"use client";

/**
 * MEH-3592: under the quantity field — what is left (a units cap) and what the
 * order comes to («3 ק"ג × 13₪ = 39₪»). Wolt and Too Good To Go show the line
 * total before the button; a bare quantity left the sum to mental math.
 */
import { useTranslations } from "next-intl";
import { isolate } from "@/lib/bidi";
import { formatPrice } from "@/lib/utils";

/**
 * What an order of `quantity` comes to now. One owner, so the sum under the
 * field and the one beside the phone bar's button cannot differ (MEH-4821).
 * @param {any} gb
 * @param {number | string} quantity
 */
export function groupBuyLine(gb, quantity) {
  const qty = Math.max(1, Math.floor(Number(quantity)) || 1);
  // slk item 2 stage C: with tiers, the price reached so far (or the frozen
  // final price), not the first group price.
  const tiered = Array.isArray(gb.price_tiers) && gb.price_tiers.length > 0;
  const tierPrice = gb.final_price_per_unit ?? gb.current_unit_price;
  const groupPrice = Number(tiered && tierPrice !== null && tierPrice !== undefined ? tierPrice : gb.price_per_unit_group);
  // MEH-4446: an order that reaches the quantity discount pays its price on
  // every unit, as the server's participant_unit_price does.
  const bulkUnits = Number(gb.bulk_min_units);
  const bulkPrice = Number(gb.bulk_price_per_unit);
  const bulkApplies = bulkUnits >= 2 && bulkPrice > 0 && qty >= bulkUnits && bulkPrice < groupPrice;
  const price = bulkApplies ? bulkPrice : groupPrice;
  return { qty, price, total: Math.round(qty * price * 100) / 100 };
}

/** @param {{ gb: any, quantity: number | string }} props */
export default function GroupBuyLineTotal({ gb, quantity }) {
  const t = useTranslations("group_buys.detail");
  const { qty, price, total } = groupBuyLine(gb, quantity);
  const hasPrice = Number.isFinite(price) && price > 0;
  const hasLeft = typeof gb.units_left === "number";
  if (!hasPrice && !hasLeft) return null;
  return (
    <div className="space-y-1 text-sm">
      {hasLeft && (
        <p className="text-fg-muted" data-testid="group-buy-units-left">
          {t("units_left", { count: gb.units_left, unit: isolate(gb.unit || t("unit_fallback")) })}
        </p>
      )}
      {hasPrice && (
        <p className="font-medium text-text" data-testid="group-buy-line-total">
          {t("line_total", {
            qty,
            unit: isolate(gb.unit || t("unit_fallback")),
            price: formatPrice(price),
            total: formatPrice(total),
          })}
        </p>
      )}
    </div>
  );
}
