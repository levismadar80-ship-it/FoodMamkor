// @ts-check
/**
 * Module:   NameUnitPrice
 * Purpose:  The price per 100 grams under the price of a product without sizes, when
 *           its own name says how much it holds. During a sale, of the sale price.
 * Does NOT: show for a product priced by weight, by the pack or per person,
 *           one with sizes (ProductVariantsBlock does it per size), or a price range.
 * Related:  lib/size-unit-price.js (nameUnitPrice reads the name).
 * History:  MEH-4467 (creation).
 */
import { useTranslations } from "next-intl";
import { agorotToShekels } from "@/lib/money";
import { runningSale, variantsOf } from "@/lib/product-variants";
import { nameUnitPrice } from "@/lib/size-unit-price";
import { useNow } from "@/lib/use-israel-today";
import { formatPrice } from "@/lib/utils";

/** Sold one at a time. Any other unit is a weight, or may hold several («למארז», «לאדם»). */
const ONE_ITEM = ["unit", "bottle", "jar"];

/** @param {any} product @param {Date} now @returns {number | null} */
function fixedPriceOf(product, now) {
  const sale = runningSale(product, now);
  if (sale) return agorotToShekels(sale.price_agorot);
  const { price_min: low, price_max: high } = product;
  if (low === null || low === undefined || low === "") return null;
  const range = high !== null && high !== undefined && high !== "" && Number(high) !== Number(low);
  return range ? null : Number(low);
}

/** @param {{ product: any }} props */
export default function NameUnitPrice({ product }) {
  const tUnit = useTranslations("price_unit");
  const t = useTranslations("product_variants");
  const now = useNow();
  if (variantsOf(product).length > 0 || !ONE_ITEM.includes(String(product.price_unit ?? "unit"))) return null;
  const each = nameUnitPrice(product.name, fixedPriceOf(product, now));
  if (!each) return null;
  return (
    <span className="block text-xs font-normal text-fg-muted" data-testid="product-name-unit-price">
      {formatPrice(each.shekels)} {each.unit === "100ml" ? t("per_100ml") : tUnit(each.unit)}
    </span>
  );
}
