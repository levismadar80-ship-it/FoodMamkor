// @ts-check
"use client";
/**
 * Module:   HomeFeaturedProducts
 * Purpose:  Up to three products of the business in the home «היכרות» panel, a
 *           row each: photo, name and price, so a visitor sees what she can buy
 *           there before she opens the page (Etsy «Featured shop», 22/12/2026).
 * Touches:  nothing: the products arrive with the business, from the server
 *           (lib/featured-products-ssr.js) or with the visitor's place
 *           (home/HomeFeaturedForPlace.jsx).
 * Does NOT: add to a cart (a tap opens the business page), or show a product
 *           with no photo: the row is pictures or nothing.
 * Related:  app/[locale]/home/HomeStaticBlocks.jsx (HomeFeaturedProducer, the
 *           panel), components/ui/ProductThumb.jsx, components/ProductPrice.jsx
 * History:  22/12/2026 (creation, Sapir's decision card on the band) ·
 *           30/12/2026 (rows between thin lines, were tiles)
 */

import BusinessLink from "@/components/BusinessLink";
import ProductPrice from "@/components/ProductPrice";
import ProductThumb from "@/components/ui/ProductThumb";
import { productNumericPrice } from "@/lib/product-price";
import { variantPrice } from "@/lib/product-variants";
import { priceLabelText } from "@/lib/utils";

/** @param {{ product: any, href: string, alone: boolean }} props */
function FeaturedProductRow({ product, href, alone }) {
  return (
    <li>
      <BusinessLink
        href={href}
        className="flex items-center gap-3 py-2.5 transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
        data-testid="home-featured-product"
      >
        <ProductThumb
          src={product.image_url}
          name={product.name}
          px={alone ? 72 : 56}
          className={`${alone ? "w-[72px] h-[72px]" : "w-14 h-14"} rounded-lg`}
          decorative
        />
        {/* Name and price share the row, and the price drops under a long name
            when the two don't fit (large text on a small phone). */}
        <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-0.5">
          <span className="min-w-0 text-base font-medium line-clamp-2">{product.name}</span>
          <span className="text-base font-semibold">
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
 * 1 to 3 products: one row each, between thin lines, so one product never
 * leaves an empty place beside it (27/12, 30/12/2026, Sapir). Two or three
 * get a smaller photo, so the button stays near.
 * @param {{ href?: string, products?: Array<any> }} props
 */
export default function HomeFeaturedProducts({ href, products = [] }) {
  if (!href || products.length === 0) return null;
  return (
    <ul className="divide-y divide-text/15 border-y border-text/15" data-testid="home-featured-products">
      {products.map((product) => (
        <FeaturedProductRow key={product.id} product={product} href={href} alone={products.length === 1} />
      ))}
    </ul>
  );
}
