// @ts-check
"use client";
/**
 * Module:   PriceCheck
 * Purpose:  «כמה אתם גובים היום?» (MEH-4124): what the price she charges now
 *           leaves her, or how much it is short of her costs and her wage.
 *           Empty is fine: the recommended price does not depend on it.
 * Does NOT: compute (lib/pricing-calculator.js checkPrice) or hold the price
 *           (lib/use-pricing-sheet.js).
 */
import Input from "@/components/ui/Input";
import OptionalMark from "@/components/ui/OptionalMark";
import { MARKET } from "@/lib/site-region";
import { parseCostInput } from "@/lib/pricing-calculator";
import { formatPrice } from "@/lib/utils";

/** @param {{ check: { left: number, pct: number } | null, sold: "unit" | "pack" | "kg", charged: string, onCharged: (v: string) => void, t: (k: string, v?: Record<string, string | number>) => string }} props */
export default function PriceCheck({ check, sold, charged, onCharged, t }) {
  const kind = !check ? null : check.left > 0 ? "profit" : check.left < 0 ? "loss" : "even";
  return (
    <div className="mt-3 border-t border-border pt-3">
      <Input
        label={<>{t("check.label", { sold })} <OptionalMark /></>}
        type="text" inputMode="decimal" dir="ltr" autoComplete="off" startAdornment={MARKET.currencySymbol}
        value={charged} error={Number.isNaN(parseCostInput(charged)) ? t("invalid") : undefined} onChange={(e) => onCharged(e.target.value)}
      />
      <p role="status" className="mt-2 font-medium text-text empty:hidden" data-testid="pricing-check">
        {check && kind && t(`check.${kind}`, { sum: formatPrice(Math.abs(check.left)) ?? "", pct: check.pct, sold })}
      </p>
    </div>
  );
}
