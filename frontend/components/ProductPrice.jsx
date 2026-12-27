// @ts-check
/**
 * Module:   ProductPrice
 * Purpose:  A product's numeric price with what it is per (MEH-2936):
 *           «80 ש״ח לבקבוק». The price has its own span and no forced
 *           direction, so the sign sits where it does in every price (24/12/2026).
 *           While a sale runs (`product.sale`): the sale price, then the
 *           regular one struck through with «במקום».
 *           With a quantity deal (`product.multi_buy`): «3 ב-100» under it;
 *           with percent steps (`product.qty_discounts`), a line for each.
 * Does NOT: render a free-text `price_range` label — callers keep that path.
 * Related:  frontend/lib/product-price.js (productNumericPrice, productUnitLabel).
 * History:  MEH-2936 (creation); MEH-3617 (with variants: one shows its
 *           price, several that differ «מ-20₪», the lowest in stock).
 */
import { useTranslations } from "next-intl";
import StruckPrice from "@/components/ui/StruckPrice";
import { formatAgorot } from "@/lib/money";
import { productNumericPrice, productUnitLabel } from "@/lib/product-price";
import { variantPrice } from "@/lib/product-variants";
import { useNow } from "@/lib/use-israel-today";
import { formatPriceRange } from "@/lib/utils";

/**
 * @param {{ product: { price_min?: number | string | null, price_max?: number | string | null, price_unit?: string | null, sale?: { price_agorot: number, regular_agorot: number, ends_at?: string } | null, multi_buy?: { qty: number, price_agorot: number } | null, qty_discounts?: { min_qty: number, percent: number }[] | null } }} props
 */
export default function ProductPrice({ product }) {
  const tUnit = useTranslations("price_unit");
  const t = useTranslations("product_variants");
  const now = useNow();
  // A page cached before the sale ended still carries it: past its end the
  // order is charged the regular price, so the page shows that one too.
  const sale = product.sale && Date.parse(String(product.sale.ends_at)) > now.getTime() ? product.sale : null;
  // A sale exists only where no size has its own price, so it wins over «מ-».
  const variant = sale ? null : variantPrice(product);
  const own = variant ? formatPriceRange(variant.shekels, variant.shekels) : productNumericPrice(product);
  const price = sale ? formatAgorot(sale.price_agorot) : own;
  if (!price) return null;
  const unit = productUnitLabel(product, tUnit);
  const deal = product.multi_buy;
  return (
    <>
      {variant?.from && <span data-testid="product-price-from">{t("from")}</span>}
      <span>{price}</span>
      {unit && <span data-testid="product-price-unit"> {unit}</span>}
      {sale && (
        <>
          {" "}
          {/* Only the regular price is struck, smaller than the sale price
              (relative, so it stays smaller in a text-xs row); «במקום» stays
              plain, says what it is when read aloud, and never wraps away from
              its number. */}
          <span className="whitespace-nowrap text-[0.875em] text-fg-muted" data-testid="product-price-sale">
            {t.rich("instead", {
              price: formatAgorot(sale.regular_agorot) ?? "",
              was: (chunks) => <StruckPrice decorative={false} className="numeric">{chunks}</StruckPrice>,
            })}
          </span>
        </>
      )}
      {deal && (
        <>
          {" "}
          <span className="block text-sm font-normal text-fg-muted" data-testid="product-price-multi-buy">
            {t("multi_buy", { qty: deal.qty, price: formatAgorot(deal.price_agorot) ?? "" })}
          </span>
        </>
      )}
      {(product.qty_discounts ?? []).map((step) => (
        <span key={step.min_qty} className="block text-sm font-normal text-fg-muted" data-testid="product-price-qty-discount">
          {" "}
          {t("qty_discount", { percent: step.percent, qty: step.min_qty })}
        </span>
      ))}
    </>
  );
}
