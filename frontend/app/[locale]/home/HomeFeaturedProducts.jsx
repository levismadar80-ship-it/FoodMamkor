// @ts-check
"use client";
/**
 * Module:   HomeFeaturedProducts
 * Purpose:  Three products of the business in the home «היכרות» band, each a
 *           photo, its name and its price, so a visitor sees what she can buy
 *           there before she opens the page (Etsy «Featured shop», 22/12/2026).
 * Touches:  nothing when the server sent the products (lib/featured-products-ssr.js).
 *           Without them (another business for the visitor's city, or the
 *           server's read failed): GET /producers/{id}, once the band is near
 *           the screen.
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
import { FEATURED_PRODUCTS_MAX, pickFeaturedProducts } from "@/lib/featured-products";
import { productNumericPrice } from "@/lib/product-price";
import { variantPrice } from "@/lib/product-variants";
import { useApi } from "@/lib/use-api";
import { priceLabelText } from "@/lib/utils";

// Start the read a screen early, so the row is there when the band arrives.
const PRELOAD_MARGIN = "600px";
const THUMB_PX = 120;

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
            {/* A free-text price label shows as on the business page. */}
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
 * follows the quote as before. The server's `initial` list decides that before
 * the page is painted. Without it the browser reads, and the row keeps its
 * place meanwhile; that place closes if no product has a photo.
 * @param {{ id?: string, href?: string, initial?: Array<any> }} props
 */
export default function HomeFeaturedProducts({ id, href, initial = undefined }) {
  const asks = Boolean(id) && !initial;
  const [sentinelRef, near] = useNearViewport(PRELOAD_MARGIN, asks);
  const { data, error } = useApi(asks ? `/producers/${id}` : null, {
    enabled: near,
    transform: pickFeaturedProducts,
    view: "featured-products",
  });
  if (!id || !href) return null;
  const products = initial ?? data ?? [];
  const pending = asks && data === undefined && !error;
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
