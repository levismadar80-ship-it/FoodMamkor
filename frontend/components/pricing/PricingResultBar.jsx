// @ts-check
/**
 * Module:   PricingResultBar
 * Purpose:  The live price of the pricing calculator (MEH-4124 v2), in a
 *           compact bar that sticks to the bottom of the calculator: price per
 *           unit, and in an event order the order total. It sits under the
 *           thumb with the keyboard closed and never covers the field being
 *           typed in (v1 stuck it under the header, where it took half the
 *           phone screen).
 * Does NOT: show the full breakdown or the copy button (PricingSummary.jsx).
 * Look:     a summary row, not a button (Sapir 6/12: the green filled bar
 *           read as a floating button) — card surface, a primary top edge,
 *           the price in primary.
 * Related:  app/globals.css `--bottom-inset` — BottomNav + cookie banner +
 *           chat launcher clearance, the same offset the other bottom floats
 *           use.
 */
import { FLOATS } from "@/components/ui/floating-panel";
import { formatPrice } from "@/lib/utils";
import { surfaceLook } from "@/components/ui/surface-look";

/** @typedef {import("@/lib/pricing-calculator").PricingResult} PricingResult */

/** @param {{ result: PricingResult | null, emptyText: string, t: (k: string, v?: Record<string, string | number>) => string }} props */
export default function PricingResultBar({ result, emptyText, t }) {
  return (
    <div
      data-testid="pricing-bar"
      data-bottom-bar=""
      className={`${surfaceLook("white", "card")} sticky bottom-[var(--bottom-inset,5.5rem)] md:bottom-[calc(var(--cookie-banner-h,0px)+1rem)] mt-4 border-t-2 border-t-primary px-4 py-2.5 ${FLOATS}`}
    >
      {/* One live region that stays mounted; only its text changes. */}
      <div role="status" aria-live="polite" aria-atomic="true">
        {result ? (
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <p className="text-xs text-fg-muted">{result.byWeight ? t("result_label_kg") : result.perUnit === null ? t("result_label") : t("result_label_pack", { pack: result.packSize })}</p>
              <p className="text-2xl font-bold leading-tight text-text" data-testid="pricing-result">{formatPrice(result.price)}</p>
              {result.perUnit !== null && (
                <p className="text-xs text-fg-muted" data-testid="pricing-per-unit">{t("per_unit", { price: formatPrice(result.perUnit) ?? "" })}</p>
              )}
            </div>
            {result.total !== null && (
              <div className="ms-auto text-end">
                <p className="text-xs text-fg-muted">{t(result.byWeight ? "total_label_kg" : result.perUnit === null ? "total_label" : "total_label_pack", { qty: result.quantity })}</p>
                <p className="text-lg font-semibold text-text" data-testid="pricing-total">{formatPrice(result.total)}</p>
              </div>
            )}
          </div>
        ) : (
          <p className="text-sm text-text" data-testid="pricing-empty">{emptyText}</p>
        )}
      </div>
    </div>
  );
}
