// @ts-check
"use client";
/**
 * Module:   SearchProductRow
 * Purpose:  On the search results page (/producers?q=), a short row of the
 *           products that match the query, from several businesses, above the
 *           businesses: «גבינת עיזים» shows goat cheese from each farm that
 *           makes it. A card adds the product to its business's cart in one
 *           tap when nothing needs choosing; otherwise it opens the business
 *           page, where she picks a size or option.
 * Touches:  GET /search/products; the browser's saved cart of one business
 *           (addToSavedCart in lib/order-cart-saved.js).
 * Does NOT: list every product (8 at most, 2 per business: a magazine row,
 *           not an endless product grid), count down anything, or send an
 *           order. The cart lives on the business page (lib/use-order-cart.js).
 * Related:  backend/app/services/product_search.py (what matches, `can_add`),
 *           components/ProducersClient.jsx (the caller)
 * History:  14/12/2026 (creation: product results in search, Sapir's
 *           buying-gaps list)
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Check, ShoppingBagOpen } from "@phosphor-icons/react";

import { Link } from "@/i18n/navigation";
import Button from "@/components/ui/Button";
import SectionHeading from "@/components/ui/SectionHeading";
import ProductPrice from "@/components/ProductPrice";
import ProductThumb from "@/components/ui/ProductThumb";
import { useApi } from "@/lib/use-api";
import { SearchProductsSchema } from "@/lib/api-responses";
import { producerPath } from "@/lib/producer-path";
import { addToSavedCart, readSavedCart } from "@/lib/order-cart-saved";
import { showToast } from "@/lib/toast";

const THUMB_PX = 160;

/** @param {unknown} data */
function parseCards(data) {
  const parsed = SearchProductsSchema.safeParse(data);
  return parsed.success ? parsed.data : [];
}

/**
 * The product cards for a query, and whether they are still on their way.
 * The results page holds its list until both have arrived, so the row is
 * drawn together with the businesses and never pushes them down after the
 * first frame (rule 44; the load guard measured CLS 0.14 when it did).
 * @param {string} query
 * @param {boolean} [asTyped]
 */
export function useSearchProducts(query, asTyped = false) {
  const q = (query || "").trim();
  const { data, error } = useApi(q ? "/search/products" : null, {
    params: asTyped ? { q, as_typed: true } : { q },
    transform: parseCards,
    view: "cards",
  });
  return { cards: data ?? [], pending: Boolean(q) && data === undefined && !error };
}

/**
 * `cards` from a caller that already holds them (the results page, which
 * waits for them); otherwise the row fetches its own for `query`.
 * @param {{ query?: string, asTyped?: boolean, cards?: Array<any> }} props
 */
export default function SearchProductRow({ query = "", asTyped = false, cards: given }) {
  const t = useTranslations("producers.product_results");
  const own = useSearchProducts(given ? "" : query, asTyped);
  const cards = given ?? own.cards;
  // 0 products: nothing at all, the business list stays where it was.
  if (cards.length === 0) return null;
  return (
    <section aria-labelledby="search-products-heading" className="mb-6" data-testid="search-product-row">
      <SectionHeading id="search-products-heading" size="content" className="mb-3">
        {t("heading")}
      </SectionHeading>
      {/* `relative`: the buttons' sr-only text is absolutely positioned; without a
          positioned scroller it escapes the clip and a 390 phone lays the page out at 784. */}
      <ul
        className="relative flex gap-3 overflow-x-auto snap-x snap-mandatory pb-2 -mx-4 px-4 md:mx-0 md:px-0"
        data-testid="search-product-list"
      >
        {cards.map((card) => (
          <li key={card.id} className="snap-start shrink-0 w-40 md:w-48">
            <ProductCard card={card} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * One more of `key` in the cart `producerId` keeps in this browser.
 * @param {string} producerId
 * @param {string} key
 * @returns {"added" | "full" | "not_saved"}
 */
function addOne(producerId, key) {
  const readQuantity = () => readSavedCart(producerId)?.[key] ?? 0;
  const had = readQuantity();
  const next = addToSavedCart(producerId, key)[key] ?? 0;
  if (next <= had) return "full";
  // The storage helper can return updated picks even when its write fails.
  // A search-page add must actually be readable from the cart on the next page.
  return readQuantity() >= next ? "added" : "not_saved";
}

/**
 * @param {{ card: import("zod").infer<typeof SearchProductsSchema>[number] }} props
 */
function ProductCard({ card }) {
  const t = useTranslations("producers.product_results");
  const tCart = useTranslations("cart");
  const tError = useTranslations("error");
  const [added, setAdded] = useState(0);
  const href = producerPath({ slug: card.producer_slug, id: card.producer_id }) || "/producers";
  const onAdd = () => {
    const result = addOne(String(card.producer_id), String(card.id));
    if (result !== "added") {
      const action = { label: t("to_cart"), href };
      if (result === "not_saved") showToast.error(tError("generic"), { action });
      else showToast.info(t("cart_full", { business: card.producer_name }), { action });
      return;
    }
    setAdded((n) => n + 1);
    showToast.success(t("added", { business: card.producer_name }), { action: { label: tCart("title"), href: "/cart" } });
  };
  return (
    <article className="flex h-full flex-col rounded-lg border border-border bg-surface overflow-hidden" data-testid="search-product-card">
      <Link href={href} className="flex flex-1 flex-col focus-ring rounded-t-lg">
        <ProductThumb src={card.image_url} name={card.name} px={THUMB_PX} className="w-full aspect-square" decorative />
        <span className="flex flex-1 flex-col gap-0.5 p-3">
          <span className="font-medium text-text line-clamp-2" data-testid="search-product-name">{card.name}</span>
          <span className="text-xs text-fg-muted line-clamp-1" data-testid="search-product-business">
            {card.producer_city ? t("business_in_city", { business: card.producer_name, city: card.producer_city }) : card.producer_name}
          </span>
          <span className="mt-auto pt-1 text-sm font-semibold text-text">
            <ProductPrice product={card} />
          </span>
        </span>
      </Link>
      {card.can_add && (
        <div className="px-3 pb-3">
          <Button
            variant={added ? "secondary" : "primary"}
            size="sm"
            className="w-full"
            onClick={onAdd}
            leadingIcon={added ? <Check size={16} weight="bold" aria-hidden="true" /> : <ShoppingBagOpen size={16} aria-hidden="true" />}
            data-testid="search-product-add"
          >
            {/* The visible words start the button's name (WCAG 2.5.3); the product goes after them, for a screen reader only. */}
            {added ? t("in_cart", { count: added }) : t("add")}
            <span className="sr-only">{added ? t("add_more_sr", { product: card.name }) : t("add_sr", { product: card.name })}</span>
          </Button>
        </div>
      )}
    </article>
  );
}
