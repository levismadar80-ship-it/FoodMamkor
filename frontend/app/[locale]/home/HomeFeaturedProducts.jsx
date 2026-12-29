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

const THUMB_PX = 128;

/** @param {{ product: any, href: string, wide?: boolean }} props */
function ProductTile({ product, href, wide = false }) {
  return (
    <li className="min-w-0">
      <BusinessLink
        href={href}
        className={`flex h-full ${wide ? "flex-row items-stretch" : "flex-col"} overflow-hidden rounded-lg bg-background text-text transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-on-dark`}
        data-testid="home-featured-product"
      >
        <ProductThumb
          src={product.image_url}
          name={product.name}
          px={THUMB_PX}
          className={wide ? "w-[min(8rem,35%)] shrink-0 aspect-square" : "w-full aspect-square"}
          decorative
        />
        <span className={`flex flex-1 flex-col gap-0.5 ${wide ? "justify-center p-3 md:p-4" : "p-2"}`}>
          <span className={`${wide ? "text-base" : "text-sm"} font-medium line-clamp-2`}>{product.name}</span>
          <span className={`${wide ? "mt-1" : "mt-auto"} text-sm font-semibold`}>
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
 * 1 product: one wide row, photo beside name and price, across the column
 * (27/12/2026, Sapir: a lone small tile left an empty two thirds).
 * The photo is capped at 35% of the row: at 200% text on a small phone a
 * fixed width left no room for the name.
 * 2 products: two columns. 3: three columns.
 * @param {{ href?: string, products?: Array<any> }} props
 */
export default function HomeFeaturedProducts({ href, products = [] }) {
  if (!href || products.length === 0) return null;
  const cols = products.length === 1 ? "grid-cols-1" : products.length === 2 ? "grid-cols-2" : "grid-cols-3";
  return (
    <ul className={`grid ${cols} gap-2 md:gap-3`} data-testid="home-featured-products">
      {products.map((product) => (
        <ProductTile key={product.id} product={product} href={href} wide={products.length === 1} />
      ))}
    </ul>
  );
}
