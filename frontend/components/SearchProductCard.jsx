// @ts-check
"use client";
/**
 * Module:   SearchProductCard
 * Purpose:  One product card as a shopper meets it in search results: photo,
 *           name, business and city, price, and «הוספה לסל» when nothing
 *           needs choosing. The same card is the live demo on /join
 *           (`demo`), so a business owner taps the real thing, not a picture.
 * Touches:  the browser's saved cart of one business (addToSavedCart in
 *           lib/order-cart-saved.js), never in `demo` mode.
 * Does NOT: fetch anything (the caller passes the card), or send an order:
 *           the cart lives on the business page (lib/use-order-cart.js).
 * Related:  components/SearchProductRow.jsx (the search row) ·
 *           components/join/JoinDemoProduct.jsx (the /join demo)
 * History:  14/12/2026 (creation inside SearchProductRow) · MEH-4619 (own
 *           module + `demo`, 21/12/2026, the /join live card from the
 *           QuickFood review).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Check, ShoppingBagOpen } from "@phosphor-icons/react";

import { Link } from "@/i18n/navigation";
import Button from "@/components/ui/Button";
import ProductPrice from "@/components/ProductPrice";
import ProductThumb from "@/components/ui/ProductThumb";
import { producerPath } from "@/lib/producer-path";
import { addToSavedCart, readSavedCart } from "@/lib/order-cart-saved";
import { showToast } from "@/lib/toast";

const THUMB_PX = 160;

/**
 * One more of `key` in the cart `producerId` keeps in this browser.
 * @param {string} producerId
 * @param {string} key
 * @returns {"added" | "full" | "not_saved"} "full" when the cart is full
 *   (lib/order-cart.js MAX_LINES, MAX_QTY_PER_ITEM) and stayed as it was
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

/** The card's body: photo, name, business, price. */
function CardBody({ card }) {
  const t = useTranslations("producers.product_results");
  return (
    <>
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
    </>
  );
}

/**
 * @param {{ card: any, demo?: boolean, demoAddedText?: string }} props
 *   `demo`: no link and no cart; «הוספה לסל» only changes the button and
 *   shows `demoAddedText`.
 */
export default function SearchProductCard({ card, demo = false, demoAddedText = "" }) {
  const t = useTranslations("producers.product_results");
  const tCart = useTranslations("cart");
  const tError = useTranslations("error");
  const [added, setAdded] = useState(0);
  const href = producerPath({ slug: card.producer_slug, id: card.producer_id }) || "/producers";
  const onAdd = () => {
    if (demo) {
      // MEH-4619: the demo writes nothing, so no cart of a real business fills up.
      setAdded((n) => n + 1);
      showToast.success(demoAddedText);
      return;
    }
    const result = addOne(String(card.producer_id), String(card.id));
    if (result !== "added") {
      const action = { label: t("to_cart"), href };
      if (result === "not_saved") showToast.error(tError("generic"), { action });
      else showToast.info(t("cart_full", { business: card.producer_name }), { action });
      return;
    }
    setAdded((n) => n + 1);
    showToast.success(t("added", { business: card.producer_name }), {
      action: { label: tCart("title"), href: "/cart" },
    });
  };
  return (
    <article className="flex h-full flex-col rounded-lg border border-border bg-surface overflow-hidden" data-testid="search-product-card">
      {demo ? (
        <div className="flex flex-1 flex-col">
          <CardBody card={card} />
        </div>
      ) : (
        <Link href={href} className="flex flex-1 flex-col focus-ring rounded-t-lg">
          <CardBody card={card} />
        </Link>
      )}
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
