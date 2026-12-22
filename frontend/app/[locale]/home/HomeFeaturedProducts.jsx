// @ts-check
"use client";
/**
 * Module:   HomeFeaturedProducts
 * Purpose:  Three products of the business in the home «היכרות» band, each a
 *           photo, its name and its price, so a visitor sees what she can buy
 *           there before she opens the page (Etsy «Featured shop», 22/12/2026).
 * Touches:  GET /producers/{id} (the business page's own read), once the band
 *           is near the screen.
 * Does NOT: add to a cart (a tap opens the business page), or show a product
 *           with no photo: the row is pictures or nothing.
 * Related:  app/[locale]/home/HomeStaticBlocks.jsx (HomeFeaturedProducer, the
 *           band), components/ui/ProductThumb.jsx, components/ProductPrice.jsx
 * History:  22/12/2026 (creation, Sapir's decision card on the band)
 */

import { Link } from "@/i18n/navigation";
import ProductPrice from "@/components/ProductPrice";
import ProductThumb from "@/components/ui/ProductThumb";
import useNearViewport from "@/hooks/useNearViewport";
import { FeaturedBusinessSchema } from "@/lib/api-responses";
import { orderProducts } from "@/lib/product-display-order";
import { productNumericPrice } from "@/lib/product-price";
import { variantPrice } from "@/lib/product-variants";
import { useApi } from "@/lib/use-api";
import { priceLabelText } from "@/lib/utils";

const FEATURED_PRODUCTS_MAX = 3;
// Start the read a screen early, so the row is there when the band arrives.
const PRELOAD_MARGIN = "600px";
const THUMB_PX = 120;

/**
 * The first products that have a photo, in the order the business page
 * shows them (groups first, lib/product-display-order.js).
 * @param {unknown} data
 * @returns {Array<any>}
 */
export function pickFeaturedProducts(data) {
  const parsed = FeaturedBusinessSchema.safeParse(data);
  if (!parsed.success) return [];
  const products = orderProducts(
    /** @type {Array<any>} */ (parsed.data.products ?? []),
    /** @type {Array<any>} */ (parsed.data.product_groups ?? []),
  );
  return products.filter((p) => p.image_url).slice(0, FEATURED_PRODUCTS_MAX);
}

/** @param {{ product: any, href: string }} props */
function ProductTile({ product, href }) {
  return (
    <li className="min-w-0">
      <Link
        href={href}
        className="flex h-full flex-col overflow-hidden rounded-lg bg-background text-text transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-on-dark"
        data-testid="home-featured-product"
      >
        <ProductThumb src={product.image_url} name={product.name} px={THUMB_PX} className="w-full aspect-square" decorative />
        <span className="flex flex-1 flex-col gap-0.5 p-2">
          <span className="text-sm font-medium line-clamp-2">{product.name}</span>
          <span className="mt-auto text-sm font-semibold">
            {/* A free-text price («מ-250 ₪») shows as on the business page. */}
            {variantPrice(product) || productNumericPrice(product) ? (
              <ProductPrice product={product} />
            ) : (
              priceLabelText(product.price_range)
            )}
          </span>
        </span>
      </Link>
    </li>
  );
}

/**
 * 0 products (none with a photo, or the read failed): nothing, the button
 * follows the quote as before. While the read is on its way the row keeps
 * its place, so nothing below it moves when it lands.
 * @param {{ id?: string, href?: string }} props
 */
export default function HomeFeaturedProducts({ id, href }) {
  const [sentinelRef, near] = useNearViewport(PRELOAD_MARGIN, Boolean(id));
  const { data, error } = useApi(id ? `/producers/${id}` : null, {
    enabled: near,
    transform: pickFeaturedProducts,
    view: "featured-products",
  });
  if (!id || !href) return null;
  const pending = data === undefined && !error;
  const products = data ?? [];
  // The read has landed: nothing to watch, and no empty box adding a gap.
  if (!pending && products.length === 0) return null;
  return (
    <div ref={sentinelRef}>
      {pending ? (
        <div className="grid grid-cols-3 gap-2 md:gap-3" aria-hidden="true" data-testid="home-featured-products-slot">
          {Array.from({ length: FEATURED_PRODUCTS_MAX }, (_, i) => (
            // A tile's shape: the square photo plus two name lines and the price.
            <div key={i} className="rounded-lg bg-background/10">
              <div className="aspect-square" />
              <div className="h-[4.75rem]" />
            </div>
          ))}
        </div>
      ) : (
        <ul className="grid grid-cols-3 gap-2 md:gap-3" data-testid="home-featured-products">
          {products.map((product) => (
            <ProductTile key={product.id} product={product} href={href} />
          ))}
        </ul>
      )}
    </div>
  );
}
