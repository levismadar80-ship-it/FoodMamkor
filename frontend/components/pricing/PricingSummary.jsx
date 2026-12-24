// @ts-check
"use client";
/**
 * Module:   PricingSummary
 * Purpose:  Where the price goes (MEH-4124 v2): one row per part of the
 *           price, the share that is really profit, and a button that copies
 *           a ready quote for a customer (WhatsApp, text message).
 * Does NOT: compute anything (lib/pricing-calculator.js).
 * Related:  lib/clipboard.js copyText — the site's one copy helper.
 */
import { useState } from "react";
import ActionRow from "@/components/ui/ActionRow";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import { copyText } from "@/lib/clipboard";
import { formatPrice } from "@/lib/utils";
import { roundUpPrice } from "@/lib/pricing-calculator";

/** @typedef {import("@/lib/pricing-calculator").PricingResult} PricingResult */

const PART_KEYS = /** @type {const} */ (["materials", "labour", "packaging", "overhead", "fee", "vat", "profit"]);

/**
 * The quote a customer reads. No emoji, no exclamation mark (Sapir's rule
 * for every message sent in a business's name).
 * @param {PricingResult} r @param {boolean} vat @param {(k: string, v?: Record<string, string | number>) => string} t
 */
export function quoteText(r, vat, t) {
  const price = formatPrice(r.price) ?? "";
  const total = formatPrice(r.total) ?? "";
  const pack = r.perUnit !== null;
  if (r.byWeight) {
    const kg = r.total === null ? t("quote.kg", { price }) : t("quote.kg_event", { qty: r.quantity, price, total });
    return vat ? `${kg} ${t("quote.vat_included")}` : kg;
  }
  const base = r.total === null
    ? (pack ? t("quote.pack", { price, pack: r.packSize }) : t("quote.unit", { price }))
    : (pack ? t("quote.pack_event", { qty: r.quantity, pack: r.packSize, price, total }) : t("quote.event", { qty: r.quantity, price, total }));
  return vat ? `${base} ${t("quote.vat_included")}` : base;
}

/** @param {{ result: PricingResult, vat: boolean, onReset: () => void, t: (k: string, v?: Record<string, string | number>) => string }} props */
export default function PricingSummary({ result, vat, onReset, t }) {
  // What was copied, and whether it worked. «הועתק» shows only while the
  // quote on screen is still the one that was copied.
  const [copy, setCopy] = useState(/** @type {{ text: string, ok: boolean } | null} */ (null));
  const quote = quoteText(result, vat, t);
  // Rounded up so the margin never shrinks (lib/pricing-calculator.js).
  const rounded = roundUpPrice(result.price);
  const copied = copy && copy.text === quote ? copy.ok : null;
  const onCopy = () => {
    // No await before copyText: Safari counts the write as part of the tap only in this tick.
    copyText(quote).then((ok) => setCopy({ text: quote, ok }));
  };
  const rows = PART_KEYS.filter((k) => k === "profit" || result.parts[k] > 0);
  return (
    <div className="mt-4 rounded-lg border border-border bg-surface p-3" data-testid="pricing-summary">
      <p className="mb-2 font-semibold text-text">{t(result.byWeight ? "summary_title_kg" : result.perUnit === null ? "summary_title" : "summary_title_pack")}</p>
      <dl className="space-y-1 text-sm">
        {rows.map((k) => (
          <div key={k} className="flex justify-between gap-3">
            <dt className="text-text/90">{t(k === "packaging" && result.perUnit !== null ? "parts.packaging_pack" : `parts.${k}`)}</dt>
            <dd dir="ltr" className="font-medium text-text">{formatPrice(result.parts[k])}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-sm text-text/90" data-testid="pricing-profit-share">
        {t("profit_share", { pct: result.profitSharePct })}
        {rounded > result.price && ` ${t("round_hint", { price: formatPrice(rounded) })}`}
      </p>
      <ActionRow className="mt-3">
        <Button type="button" size="sm" onClick={onCopy} data-testid="pricing-copy" aria-live="polite">
          {copied === true ? t("copied") : t("copy")}
        </Button>
        <Button type="button" size="sm" variant="secondary" onClick={onReset}>{t("reset")}</Button>
      </ActionRow>
      {copied === false && <InlineMessage className="mt-2">{t("copy_failed")}</InlineMessage>}
    </div>
  );
}
