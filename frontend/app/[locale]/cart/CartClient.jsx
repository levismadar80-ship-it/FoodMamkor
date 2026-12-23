// @ts-check
"use client";
/**
 * Module:   CartClient
 * Purpose:  /cart («העגלות שלי»): every cart saved in this browser, one card
 *           per business, the most recently changed first.
 * Touches:  browser localStorage through lib/use-saved-carts.js.
 * Does NOT: combine businesses into one order or one payment: each business
 *           gets its own order (Wolt keeps a basket per venue;
 *           research 14/12/2026). The card owns its reads (CartBusinessCard).
 * States:   before hydration a skeleton (the server cannot know the carts) ·
 *           0 carts: empty state with a link to the businesses · 1 or many:
 *           one card each.
 * History:  MEH-4069 follow-up 14/12/2026 (Sapir «מאשרת»)
 */

import { useEffect } from "react";
import { ShoppingBag } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";

import EmptyState from "@/components/ui/EmptyState";
import PageTitle from "@/components/ui/PageTitle";
import { SkeletonBlock } from "@/components/Skeleton";
import { useHydrated } from "@/lib/use-client-store";
import { useSavedCarts } from "@/lib/use-saved-carts";
import CartBusinessCard, { dropCartUndo } from "./CartBusinessCard";

export default function CartClient() {
  const t = useTranslations("cart");
  // The same words as the empty «ההזמנות שלי» (messages-hygiene: one key per string).
  const tOrders = useTranslations("my_orders");
  const hydrated = useHydrated();
  const carts = useSavedCarts();
  // «ביטול» belongs to this page: the business page keeps its own copy of the cart.
  useEffect(() => dropCartUndo, []);

  let body;
  if (!hydrated) {
    body = <SkeletonBlock className="block h-40 w-full rounded-lg" aria-busy="true" />;
  } else if (carts.length === 0) {
    body = (
      <EmptyState
        icon={ShoppingBag}
        circle
        title={t("empty_title")}
        description={t("empty_body")}
        ctaLabel={tOrders("empty_cta")}
        ctaHref="/producers"
      />
    );
  } else {
    body = (
      <div className="space-y-4" data-testid="cart-list">
        {carts.map((cart) => (
          <CartBusinessCard key={cart.producerId} producerId={cart.producerId} picks={cart.picks} />
        ))}
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto px-4 py-8" data-testid="cart-page">
      <PageTitle kind="tool" className="mb-2" id="cart-title" tabIndex={-1}>{t("title")}</PageTitle>
      <p className="mb-6 text-base text-fg-muted">{t("intro")}</p>
      {body}
    </div>
  );
}
