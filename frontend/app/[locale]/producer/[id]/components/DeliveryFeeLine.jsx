// @ts-check
/**
 * Module:   DeliveryFeeLine
 * Purpose:  What a delivery costs, among the facts under the business's name:
 *           its price, and the total that makes it free. Buyers look for it before they
 *           choose, and it stood only in the delivery section further down.
 * Does NOT: list the areas (DeliveryBlock does). A free total is left out when
 *           an area has one of its own: with no city known it could be wrong.
 * Related:  components/DeliveryBlock.jsx (the same words), lib/delivery-fee.js
 * History:  MEH-4467 (creation, Sapir 28/12)
 */
import { Truck } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { resolveDeliveryFee } from "@/lib/delivery-fee";
import { formatPrice } from "@/lib/utils";
import DotFacts from "@/components/ui/DotFacts";

/** @param {{ producer: any, className?: string }} props */
export default function DeliveryFeeLine({ producer: p, className = "" }) {
  const t = useTranslations("group_buys.delivery");
  if (!p.delivers) return null;
  // A nationwide business's rows are zones on other terms (MEH-3511).
  const areas = p.delivery_nationwide ? [] : (p.delivery_areas ?? []);
  const { fee, from } = resolveDeliveryFee(p.delivery_fee, areas);
  const total = p.free_delivery_above ?? null;
  const ownTotals = (p.delivery_areas ?? []).some((/** @type {any} */ a) => a?.free_delivery_above != null && a.free_delivery_above !== total);
  const free = fee === 0 && !from;
  const parts = [
    fee != null && (free ? t("fee_free") : t(from ? "fee_from" : "fee", { amount: String(formatPrice(fee)) })),
    total != null && !free && !ownTotals && t("free_above", { amount: String(formatPrice(total)) }),
  ].filter(Boolean);
  if (fee == null || parts.length === 0) return null;
  return (
    <p className={`flex items-center gap-1 text-sm text-muted ${className}`} data-testid="delivery-fee-line">
      <Truck size={14} aria-hidden="true" className="shrink-0" />
      <DotFacts as="span" className="min-w-0" facts={parts} />
    </p>
  );
}
