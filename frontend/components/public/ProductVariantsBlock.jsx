// @ts-check
"use client";
/**
 * Module:   ProductVariantsBlock
 * Purpose:  In the product sheet, the product's sizes or flavours, each with
 *           its price. When the business takes orders on the site, each one
 *           has its own «הוספה», so a product with variants is added only
 *           with a choice (MEH-3617).
 * Does NOT: render for a product with fewer than two variants: one variant is
 *           applied without a choice (lib/product-variants.js::needsChoice).
 *           Does NOT hold the picks — ProducerDetail does (use-order-cart).
 * Related:  components/public/ProductSheet.jsx (the host),
 *           components/public/OrderStepper.jsx (the control per variant)
 * History:  MEH-3617 (creation)
 */

import { useTranslations } from "next-intl";

import WasPrice from "@/components/WasPrice";
import OrderStepper from "@/components/public/OrderStepper";
import { lineKey, needsChoice, pickedOf, runningSale, variantsOf } from "@/lib/product-variants";
import { formatPrice } from "@/lib/utils";
import { variantCap } from "@/lib/daily-stock";
import { quantityRule, tooFewLeft } from "@/lib/order-quantity";
import { useManualOrder } from "@/lib/preview-mode";
import { agorotToShekels } from "@/lib/money";
import { useNow } from "@/lib/use-israel-today";
import { sizeUnitPrices } from "@/lib/size-unit-price";
import RowList from "@/components/ui/RowList";

/**
 * @param {{
 *   product: { id: string, name: string, price_min?: number | string | null, price_unit?: string | null, variants?: { id: string, name: string, price_agorot?: number | null, in_stock: boolean }[] | null, sale?: import("@/lib/product-variants").Sale | null },
 *   orderable?: { id: string, in_stock: boolean, variants?: { id: string, name: string, price_agorot: number, regular_agorot?: number | null, in_stock: boolean }[] } | null,
 *   picks?: Record<string, number>,
 *   onChange?: (key: string, qty: number) => void,
 * }} props
 */
export default function ProductVariantsBlock({ product, orderable = null, picks = {}, onChange }) {
  const t = useTranslations("product_variants");
  const tCart = useTranslations("producer.detail.order_cart");
  const tUnit = useTranslations("price_unit");
  const manual = useManualOrder();
  const sale = runningSale(product, useNow());
  if (!needsChoice(product)) return null;
  const menuVariants = new Map(variantsOf(orderable ?? {}).map((v) => [v.id, v]));
  // Fewer left of all sizes than one order may take, none picked: sold out.
  const rule = quantityRule(orderable);
  const noneFits = !manual && rule.least > 1 && pickedOf(picks, product.id) === 0 && tooFewLeft(orderable, rule);
  // Daily stock: a variant's own room, and the product's room less the
  // other variants already in the cart.
  const capOf = (/** @type {string} */ id) => {
    const others = variantsOf(product).reduce((sum, o) => (o.id === id ? sum : sum + (picks[lineKey(product.id, o.id)] ?? 0)), 0);
    return variantCap(/** @type {any} */ (menuVariants.get(id))?.left ?? null, /** @type {any} */ (orderable)?.left ?? null, others);
  };
  // A percent sale: the menu carries both prices, else the page's own.
  const saleOf = (/** @type {any} */ v) => {
    /** @type {any} */
    const menu = menuVariants.get(v.id);
    return menu ? menu.regular_agorot && menu : sale?.sizes?.find((s) => s.id === v.id);
  };
  // What the row shows, so the price per unit is worked out from the same number.
  const shekelsOf = (/** @type {any} */ v) => {
    // An option without a price of its own costs the product's sale price.
    const now = menuVariants.get(v.id) || saleOf(v) || (v.price_agorot == null && !sale?.sizes && sale);
    return now ? agorotToShekels(now.price_agorot) : priceOf(product, v);
  };
  // Not for a product sold by weight: its price is per kilo already.
  const perUnit = ["kg", "100g", "liter"].includes(String(product.price_unit))
    ? {}
    : sizeUnitPrices(variantsOf(product).map((v) => ({ id: v.id, name: v.name, shekels: shekelsOf(v) })));
  return (
    <section aria-labelledby="product-variants-title" data-testid="product-variants">
      <h3 id="product-variants-title" className="text-sm font-medium text-text">
        {t("list_title")}
      </h3>
      {orderable && <p className="text-xs text-fg-muted mt-0.5">{t("pick_hint")}</p>}
      <RowList className="mt-2">
        {variantsOf(product).map((v) => {
          const menu = menuVariants.get(v.id);
          const onSale = saleOf(v);
          const price = formatPrice(shekelsOf(v));
          const each = perUnit[v.id];
          return (
            <li key={v.id} className="flex flex-wrap items-center justify-between gap-x-3 py-2 min-h-[52px]" data-testid="product-variant-row">
              {/* A gap, not a margin: the price has its own span, so its inline
                  start is the side away from the name. */}
              <span className={`flex min-w-0 flex-1 basis-28 flex-wrap items-baseline gap-x-2 ${v.in_stock ? "text-text" : "text-fg-muted"}`}>
                <span>{v.name}</span>
                {price && <span>{price}</span>}
                {onSale && <WasPrice agorot={onSale.regular_agorot} className="text-sm" testId="product-variant-was" />}
                {each && (
                  <span className="basis-full text-xs text-fg-muted" data-testid="product-variant-unit-price">
                    {formatPrice(each.shekels)} {each.unit === "100ml" ? t("per_100ml") : tUnit(each.unit)}
                  </span>
                )}
              </span>
              {orderable && menu && onChange ? (
                <OrderStepper
                  product={{ id: lineKey(product.id, v.id), name: `${product.name} · ${v.name}`, in_stock: menu.in_stock && orderable.in_stock, left: noneFits ? 0 : capOf(v.id) }}
                  qty={picks[lineKey(product.id, v.id)] ?? 0}
                  onChange={onChange}
                />
              ) : (
                !v.in_stock && <span className="text-sm text-fg-muted" data-testid="product-variant-sold-out">{tCart("sold_out")}</span>
              )}
            </li>
          );
        })}
      </RowList>
    </section>
  );
}

/**
 * The variant's price in shekels on a page that takes no orders: its own, or
 * the product's.
 * @param {{ price_min?: number | string | null }} product
 * @param {{ price_agorot?: number | null }} variant
 * @returns {number | string | null}
 */
function priceOf(product, variant) {
  if (typeof variant.price_agorot === "number") return agorotToShekels(variant.price_agorot);
  return product.price_min ?? null;
}
