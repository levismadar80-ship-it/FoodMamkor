// @ts-check
/**
 * Module:   OrderOpenLine
 * Purpose:  The line above a business's products that says ordering is open
 *           («אפשר להזמין באתר»), plus «אישור אוטומטי» with a check icon
 *           once the menu says the business confirms orders by itself, as
 *           Airbnb marks Instant Book on the listing, before the booking step.
 * Does NOT: decide auto-confirm (backend `auto_confirms`, menu `auto_confirm`);
 *           the order sheet's own note is AutoConfirmNote.
 * Related:  app/[locale]/producer/[id]/components/ProducerSections.jsx,
 *           components/public/AutoConfirmNote.jsx
 * History:  MEH-4467 (15/12/2026, Sapir approved the recommendation).
 */
import { CheckCircle } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { stockSlots } from "@/lib/daily-stock";
import { unitPriceAgorot } from "@/lib/order-cart";
import { lineKey, variantsOf } from "@/lib/product-variants";
import { slotsForProducts } from "@/lib/product-weekdays";

/** @typedef {import("@/lib/order-cart").OrderMenu} OrderMenu */

/**
 * A conservative witness: a simple, in-stock fixed-price line can meet the
 * menu minimum by itself on an offered slot. This is business capability,
 * not a promise about a particular basket, delivery city or later availability.
 * @param {OrderMenu | null | undefined} menu
 */
function hasAutoConfirmOffer(menu) {
  if (!menu?.auto_confirm || menu.time_mode === "day" || !menu.slots.length) return false;
  const minimum = menu.min_order_agorot ?? 0;
  const now = new Date();
  const futureSlots = menu.slots.filter((slot) => Date.parse(slot.start) > now.getTime());
  return menu.products.some((product) => {
    if (!product.in_stock || product.option_groups?.length) return false;
    const slots = slotsForProducts(
      futureSlots.filter((slot) => !product.contains_alcohol || slot.alcohol_ok),
      [product],
      now,
    );
    const variants = variantsOf(product);
    if (variants.length) {
      return variants.some((variant) => variant.in_stock && variant.price_is_estimate === false
        && variant.price_agorot >= minimum
        && stockSlots(slots, menu, { [lineKey(product.id, variant.id)]: 1 }).slots.length > 0);
    }
    return product.price_is_estimate === false && unitPriceAgorot(product) >= minimum
      && stockSlots(slots, menu, { [lineKey(product.id, null)]: 1 }).slots.length > 0;
  });
}

/** @param {{ menu?: OrderMenu | null }} props */
export default function OrderOpenLine({ menu }) {
  const autoConfirm = hasAutoConfirmOffer(menu);
  const t = useTranslations("producer.detail");
  return (
    <p className="text-sm font-medium text-primary mb-3" data-testid="order-open-line">
      {t("order_cart.open_line")}
      {autoConfirm && (
        <span className="ms-2 inline-flex items-center gap-1 whitespace-nowrap" data-testid="order-auto-confirm-mark">
          <span aria-hidden="true" className="text-fg-muted">·</span>
          <CheckCircle aria-hidden="true" weight="fill" className="h-3.5 w-3.5" />
          {t("order_sheet.auto_title")}
        </span>
      )}
    </p>
  );
}
