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
 *           0 carts: empty state (it explains, so no intro line), «צפית
 *           לאחרונה» (from 3 views) and the businesses that take orders here ·
 *           1 or many: the intro line and one card each.
 * History:  MEH-4069 follow-up 14/12/2026 (Sapir «מאשרת»)
 */

import { useEffect } from "react";
import { useTranslations } from "next-intl";

import EmptyPageBusinesses from "@/components/EmptyPageBusinesses";
import OrderSheetCartReminder from "@/components/public/OrderSheetCartReminder"; // Refs MEH-4069
import EmptyState from "@/components/ui/EmptyState";
import PageTitle from "@/components/ui/PageTitle";
import { SkeletonBlock } from "@/components/Skeleton";
import { useHydrated } from "@/lib/use-client-store";
import { useSavedCarts } from "@/lib/use-saved-carts";
import CartBusinessCard, { dropCartUndo } from "./CartBusinessCard";

/** @param {{ initialBusinesses?: import("@/lib/empty-page-businesses").StripBusiness[] | null }} props */
export default function CartClient({ initialBusinesses = null }) {
  const t = useTranslations("cart");
  const hydrated = useHydrated();
  const carts = useSavedCarts();
  // «ביטול» belongs to this page: the business page keeps its own copy of the cart.
  useEffect(() => dropCartUndo, []);

  let body;
  if (!hydrated) {
    body = <SkeletonBlock className="block h-40 w-full rounded-lg" aria-busy="true" />;
  } else if (carts.length === 0) {
    body = (
      // Sapir 23/12/2026: businesses to go on with, not only a message.
      <div data-testid="cart-empty">
        <EmptyState quiet headingLevel={2} title={t("empty_title")} description={t("empty_body")} />
        <EmptyPageBusinesses kind="order" recent initial={initialBusinesses} cols={3} />
      </div>
    );
  } else {
    body = (
      <div className="space-y-4" data-testid="cart-list">
        {carts.map((cart) => (
          <CartBusinessCard key={cart.producerId} producerId={cart.producerId} picks={cart.picks} />
        ))}
        <OrderSheetCartReminder carts={carts} place="cart" />
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto px-4 py-8" data-testid="cart-page">
      <PageTitle kind="tool" className="mb-2" id="cart-title" tabIndex={-1}>{t("title")}</PageTitle>
      {/* With no carts the empty state says the same in its own words. */}
      {hydrated && carts.length > 0 && <p className="mb-6 text-base text-fg-muted">{t("intro")}</p>}
      {body}
    </div>
  );
}
