// @ts-check
"use client";
/**
 * Module:   OrderPairs
 * Purpose:  «מתאים גם» under the lines of the order: up to three products the
 *           business named beside what is in the cart, each one tap away.
 * Does NOT: add anything by itself, or show when there is nothing to offer.
 * Related:  lib/product-pairs.js (which ones), components/public/OrderSheet.jsx
 * History:  27/12/2026 (creation)
 */

import { useId, useRef } from "react";
import { useTranslations } from "next-intl";

import OrderStepper from "@/components/public/OrderStepper";
import Heading from "@/components/ui/Heading";
import Box from "@/components/ui/Box";
import ProductThumb from "@/components/ui/ProductThumb";
import { agorotToShekels } from "@/lib/money";
import { quantityRule } from "@/lib/order-quantity";
import { pairLine } from "@/lib/product-pairs";
import { productUnitLabel } from "@/lib/product-price";
import useQuantityText from "@/lib/use-quantity-text";
import { formatPriceRange } from "@/lib/utils";
import { variantsOf } from "@/lib/product-variants";

const THUMB_PX = 44;

/** What it costs: one size's own price, else the product's. @param {any} product */
function pairPrice(product) {
  const only = variantsOf(product)[0];
  const [low, high] = only ? [only.price_agorot, only.price_agorot] : [product.price_min_agorot, product.price_max_agorot];
  return formatPriceRange(agorotToShekels(low), agorotToShekels(high));
}

/** @param {{ products: any[], onAdd: (key: string, qty: number) => void }} props */
export default function OrderPairs({ products, onAdd }) {
  const t = useTranslations("producer.detail.order_sheet");
  const tUnit = useTranslations("price_unit");
  const { ruleLine } = useQuantityText();
  const titleId = useId();
  const root = useRef(/** @type {HTMLElement | null} */ (null));
  if (products.length === 0) return null;
  const add = (/** @type {string} */ key, /** @type {number} */ qty) => {
    // The pressed row leaves for the lines above: focus goes with it, to the
    // new line's «+», or to the folded list's row once there are four.
    const sheet = root.current?.closest("form") ?? null;
    onAdd(key, qty);
    requestAnimationFrame(() => {
      const fold = sheet?.querySelector("[data-testid=order-sheet-fold][aria-expanded=false]");
      const line = [...(sheet?.querySelectorAll("[data-testid=order-sheet-lines] [data-testid=order-stepper]") ?? [])].at(-1);
      // «+» is off when that was the last one left.
      const button = line?.querySelector("[data-testid=order-plus]:not(:disabled)") ?? line?.querySelector("[data-testid=order-minus]");
      /** @type {HTMLElement | null | undefined} */ (fold ?? button)?.focus();
    });
  };
  return (
    <Box as="section" tone="cream" corner="card" bare ref={root} aria-labelledby={titleId} className="mt-3 p-3" data-testid="order-pairs">
      <Heading level={3} size={5} variant="sans" id={titleId}>{t("pairs_title")}</Heading>
      <ul className="text-sm">
        {products.map((product) => {
          const { key } = pairLine(product);
          const rule = ruleLine(product);
          return (
            <li key={product.id} className="flex items-center gap-3 pt-2" data-testid="order-pair">
              <ProductThumb src={product.image_url} name={product.name} px={THUMB_PX} className="size-touch rounded-lg" initialClassName="text-lg" decorative />
              <span className="min-w-0 flex-1">
                <span className="block text-text">{product.name}</span>
                <span className="block text-xs text-fg-muted">{[[pairPrice(product), productUnitLabel(product, tUnit)].filter(Boolean).join(" "), rule].filter(Boolean).join(" · ")}</span>
              </span>
              <OrderStepper product={{ id: key, name: product.name, in_stock: true }} qty={0} onChange={add} compact rule={quantityRule(product)} />
            </li>
          );
        })}
      </ul>
    </Box>
  );
}
