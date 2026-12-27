// @ts-check
/**
 * Module:   ProductPrice
 * Purpose:  A product's numeric price with what it is per (MEH-2936):
 *           «80 ש״ח לבקבוק». The price has its own span and no forced
 *           direction, so the sign sits where it does in every price (24/12/2026).
 *           While a sale runs (`product.sale`): the sale price, then the
 *           regular one struck through with «במקום», and its last day under them.
 *           With a quantity deal (`product.multi_buy`): «3 ב-100» under it;
 *           with percent steps (`product.qty_discounts`), a line for each.
 * Does NOT: render a free-text `price_range` label — callers keep that path.
 * Related:  frontend/lib/product-price.js (productNumericPrice, productUnitLabel).
 * History:  MEH-2936 (creation); MEH-3617 (with variants: one shows its
 *           price, several that differ «מ-20₪», the lowest in stock).
 */
import { useLocale, useTranslations } from "next-intl";
import WasPrice from "@/components/WasPrice";
import { formatDate } from "@/lib/format-date";
import { formatAgorot } from "@/lib/money";
import { productNumericPrice, productUnitLabel } from "@/lib/product-price";
import { runningSale, saleFrom, variantPrice } from "@/lib/product-variants";
import { useNow } from "@/lib/use-israel-today";
import { formatPriceRange } from "@/lib/utils";

/**
 * @param {{ product: { price_min?: number | string | null, price_max?: number | string | null, price_unit?: string | null, sale?: import("@/lib/product-variants").Sale | null, multi_buy?: { qty: number, price_agorot: number } | null, qty_discounts?: { min_qty: number, percent: number }[] | null } }} props
 */
export default function ProductPrice({ product }) {
  const tUnit = useTranslations("price_unit");
  const t = useTranslations("product_variants");
  const now = useNow();
  const sale = runningSale(product, now);
  // The sale carries the price to show: of the cheapest size when it is a
  // percent off sizes with prices of their own.
  const variant = sale ? null : variantPrice(product);
  const own = variant ? formatPriceRange(variant.shekels, variant.shekels) : productNumericPrice(product);
  const price = sale ? formatAgorot(sale.price_agorot) : own;
  if (!price) return null;
  const unit = productUnitLabel(product, tUnit);
  const deal = product.multi_buy;
  return (
    <>
      {(sale ? saleFrom(product, sale) : variant?.from) && <span data-testid="product-price-from">{t("from")}</span>}
      <span>{price}</span>
      {unit && <span data-testid="product-price-unit"> {unit}</span>}
      {sale && (
        <>
          {" "}
          {/* Relative, so it stays smaller than the sale price in a text-xs row. */}
          <WasPrice agorot={sale.regular_agorot} className="text-[0.875em]" testId="product-price-sale" />
          {" "}
          <SaleUntil endsAt={sale.ends_at} />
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

/** Until when the sale runs. @param {{ endsAt: string }} props */
function SaleUntil({ endsAt }) {
  const t = useTranslations("product_variants");
  const locale = useLocale();
  return (
    <span className="block text-sm font-normal text-fg-muted" data-testid="product-price-sale-until">
      {t("sale_until", { date: formatDate(endsAt, locale, "dayMonthShort") })}
    </span>
  );
}
