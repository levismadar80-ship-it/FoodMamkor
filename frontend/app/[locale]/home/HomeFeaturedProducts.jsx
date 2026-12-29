// @ts-check
"use client";
/**
 * Module:   HomeFeaturedProducts
 * Purpose:  Three products of the business in the home «היכרות» band, each a
 *           photo, its name and its price, so a visitor sees what she can buy
 *           there before she opens the page (Etsy «Featured shop», 22/12/2026).
 * Touches:  nothing: the products arrive with the business, from the server
 *           (lib/featured-products-ssr.js) or with the visitor's place
 *           (home/HomeFeaturedForPlace.jsx).
 * Does NOT: add to a cart (a tap opens the business page), or show a product
 *           with no photo: the row is pictures or nothing.
 * Related:  app/[locale]/home/HomeStaticBlocks.jsx (HomeFeaturedProducer, the
 *           band), components/ui/ProductThumb.jsx, components/ProductPrice.jsx
 * History:  22/12/2026 (creation, Sapir's decision card on the band)
 */

import BusinessLink from "@/components/BusinessLink";
import ProductPrice from "@/components/ProductPrice";
import ProductThumb from "@/components/ui/ProductThumb";
import { productNumericPrice } from "@/lib/product-price";
import { variantPrice } from "@/lib/product-variants";
import { priceLabelText } from "@/lib/utils";

const THUMB_PX = 120;

/** @param {{ product: any, href: string }} props */
function ProductTile({ product, href }) {
  return (
    <li className="min-w-0">
      <BusinessLink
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
      </BusinessLink>
    </li>
  );
}

/**
 * 0 products (none with a photo, or their read failed): nothing, the button
 * follows the quote as before. The list comes with the business, so no
 * place is held for a row that may not come.
 * @param {{ href?: string, products?: Array<any> }} props
 */
export default function HomeFeaturedProducts({ href, products = [] }) {
  if (!href || products.length === 0) return null;
  return (
    <ul className="grid grid-cols-3 gap-2 md:gap-3" data-testid="home-featured-products">
      {products.map((product) => (
        <ProductTile key={product.id} product={product} href={href} />
      ))}
    </ul>
  );
}
