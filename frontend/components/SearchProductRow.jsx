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
 *           (readSavedCart / saveCart in lib/order-cart-saved.js).
 * Does NOT: list every product (8 at most, 2 per business: a magazine row,
 *           not an endless product grid), count down anything, or send an
 *           order. The cart lives on the business page (lib/use-order-cart.js).
 * Related:  backend/app/services/product_search.py (what matches, `can_add`),
 *           components/ProducersClient.jsx (the caller),
 *           components/SearchProductCard.jsx (one card, also the /join demo)
 * History:  14/12/2026 (creation: product results in search, Sapir's
 *           buying-gaps list)
 */

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";

import SectionHeading from "@/components/ui/SectionHeading";
import { optionalChunk } from "@/lib/optional-chunk";
import { useApi } from "@/lib/use-api";
import { SearchProductsSchema } from "@/lib/api-responses";

/** @param {unknown} data */
function parseCards(data) {
  const parsed = SearchProductsSchema.safeParse(data);
  return parsed.success ? parsed.data : [];
}

// 28/12: the card brings the cart code (quantities, saved carts). Only a search
// draws it, so it is fetched next to the results, not with the page's first load.
const loadCard = optionalChunk(
  () => import("@/components/SearchProductCard").then((mod) => ({ Card: mod.default })),
  "SearchProductCard",
);

/**
 * The card's own code, once a search asked for it. After a failed download
 * the answer has no `Card` (optionalChunk gives its own `default` instead): the
 * row stays away and the businesses are listed.
 * @param {boolean} wanted
 */
function useCardCode(wanted) {
  const [code, setCode] = useState(/** @type {{ Card: any } | null} */ (null));
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    loadCard().then((mod) => live && setCode({ Card: "Card" in mod ? mod.Card : null }));
    return () => {
      live = false;
    };
  }, [wanted]);
  return code;
}

/**
 * The answer is not here yet, or it has cards and their code is not.
 * @param {Array<any> | undefined} data
 * @param {object | null} code
 */
function stillComing(data, code) {
  return data === undefined || (data.length > 0 && !code);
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
  const code = useCardCode(Boolean(q));
  const pending = Boolean(q) && !error && stillComing(data, code);
  return { cards: data ?? [], Card: code?.Card, pending };
}

/**
 * `found` from a caller that already holds the answer of useSearchProducts (the results page, which
 * waits for them); otherwise the row fetches its own for `query`.
 * @param {{ query?: string, asTyped?: boolean, found?: { cards: Array<any>, Card: any } }} props
 */
export default function SearchProductRow({ query = "", asTyped = false, found }) {
  const t = useTranslations("producers.product_results");
  const own = useSearchProducts(found ? "" : query, asTyped);
  const { cards, Card } = found ?? own;
  // 0 products: nothing at all, the business list stays where it was.
  if (cards.length === 0 || !Card) return null;
  // Photo tiles only when every product has one; otherwise text cards.
  const textRow = cards.some((card) => !card.image_url);
  return (
    <section aria-labelledby="search-products-heading" className="mb-6" data-testid="search-product-row">
      <SectionHeading id="search-products-heading" size="content" className="mb-3">
        {t("heading")}
      </SectionHeading>
      {/* `relative`: the buttons' sr-only text is absolutely positioned; without a
          positioned scroller it escapes the clip and a 390 phone lays the page out at 784. */}
      <ul
        className="relative flex gap-3 overflow-x-auto snap-x snap-mandatory pb-2 -mx-4 px-4 scroll-px-4 md:mx-0 md:px-0 md:scroll-px-0"
        data-testid="search-product-list"
      >
        {cards.map((card) => (
          <li key={card.id} className={`snap-start shrink-0 ${textRow ? "w-64 md:w-72" : "w-48"}`}>
            <Card card={card} textRow={textRow} />
          </li>
        ))}
      </ul>
    </section>
  );
}
