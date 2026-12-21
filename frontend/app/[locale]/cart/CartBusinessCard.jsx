// @ts-check
"use client";
/**
 * Module:   CartBusinessCard
 * Purpose:  One business's saved cart on /cart: the business, each line
 *           with its photo and the same − n + stepper as the order sheet
 *           (OrderSheetLines: a quantity is changed or a line taken out here),
 *           the total, how much is missing to the business's minimum, and two
 *           actions: «להמשך ההזמנה» (the business page, where the same cart
 *           is restored and sent) and «לרוקן».
 * Touches:  GET /producers/{id} (name, page link) and
 *           GET /producers/{id}/order-menu (what is orderable now, prices);
 *           localStorage through saveCart / clearSavedCart.
 * Does NOT: send an order or pick a time: the order is sent from the business
 *           page (OrderSheet), which checks everything again. Prices here use
 *           the same rules as the business page's bar (lib/order-cart.js).
 * States:   loading (skeleton) · the business no longer takes site orders
 *           (menu returns 404) · temporary menu error with retry · every line gone
 *           from the menu (same) · some lines gone (a note) · all orderable.
 * History:  MEH-4069 follow-up 14/12/2026 (the cart page; photos, the
 *           stepper and the minimum after Sapir's «תחקור», same day)
 */

import { Storefront } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Link } from "@/i18n/navigation";
import OrderSheetLines from "@/components/public/OrderSheetLines";
import Button, { buttonLook } from "@/components/ui/Button";
import { SkeletonBlock } from "@/components/Skeleton";
import { useOrderBusiness } from "@/app/[locale]/order/[id]/OrderBusinessLinks";
import { GetOrderMenuProducersProducerIdOrderMenuGetResponse } from "@/lib/generated/api.zod";
import { keepOrderable, pickedLine, setQty, withDailyStock } from "@/lib/order-cart";
import { clearSavedCart, saveCart } from "@/lib/order-cart-saved";
import { formatAgorot } from "@/lib/money";
import { producerPath } from "@/lib/producer-path";
import { useApi } from "@/lib/use-api";

function parseMenu(/** @type {unknown} */ data) {
  return withDailyStock(GetOrderMenuProducersProducerIdOrderMenuGetResponse.parse(data));
}

/**
 * The lines of a cart that can still be ordered, priced as the business
 * page's bar prices them.
 * @param {Record<string, number>} picks
 * @param {import("@/lib/order-cart").OrderMenu} menu
 */
function cartLines(picks, menu) {
  const byId = new Map(menu.products.map((p) => [p.id, p]));
  const kept = keepOrderable(picks, menu.products);
  const lines = Object.entries(kept).flatMap(([key, qty]) => {
    const line = pickedLine(byId, key);
    return line ? [{ key, qty, line }] : [];
  });
  const total = lines.reduce((sum, { qty, line }) => sum + qty * line.unitAgorot, 0);
  const estimate = lines.some(({ line }) => (line.variant ? line.variant.price_is_estimate : line.product.price_is_estimate));
  const shown = Object.fromEntries(lines.map(({ key, qty }) => [key, qty]));
  const short = menu.min_order_agorot != null && total < menu.min_order_agorot ? menu.min_order_agorot - total : 0;
  return { lines, shown, byId, total, estimate, short, gone: Object.keys(picks).length - lines.length };
}

/** @param {{ producerId: string, picks: Record<string, number> }} props */
export default function CartBusinessCard({ producerId, picks }) {
  const t = useTranslations("cart");
  const tShare = useTranslations("share");
  const tError = useTranslations("error");
  const [storageFailed, setStorageFailed] = useState(false);
  const { data: producer } = useOrderBusiness(producerId);
  const { data, error, isLoading, isValidating, mutate } = useApi(`/producers/${producerId}/order-menu`, { transform: parseMenu, view: "cart-menu" });
  const menu = error ? null : data;
  const retryableError = error && error.response?.status !== 404;
  const href = producer ? producerPath(producer) : null;
  const name = producer?.name ?? tShare("wa_message_business_fallback");
  const priced = menu ? cartLines(picks, menu) : null;
  const usable = Boolean(priced && priced.lines.length > 0);

  return (
    <section className="rounded-lg border border-border bg-surface p-4" data-testid="cart-business" data-producer-id={producerId}>
      <div className="flex items-center gap-2 mb-3">
        <Storefront size={20} aria-hidden="true" className="text-primary shrink-0" />
        {href ? (
          <Link href={href} className="font-semibold text-lg text-primary hover:underline focus-ring">{name}</Link>
        ) : (
          <span className="font-semibold text-lg text-text">{name}</span>
        )}
      </div>

      {isLoading ? (
        <div aria-busy="true" className="space-y-2">
          <SkeletonBlock className="block h-5 w-3/4" />
          <SkeletonBlock className="block h-5 w-1/2" />
        </div>
      ) : retryableError ? (
        <div className="space-y-2">
          <p role="status" className="text-base text-fg-muted">{tError("generic")}</p>
          <Button variant="text" size="sm" disabled={isValidating} onClick={() => void mutate()}>
            {tError("retry")}
          </Button>
        </div>
      ) : usable && priced ? (
        <>
          <div className="border-t border-border">
            {/* − to 0 takes the line out; the last line out removes the cart. */}
            <OrderSheetLines picks={priced.shown} byId={priced.byId} onChange={(key, qty) => setStorageFailed(!saveCart(producerId, setQty(picks, { id: key, qty })))} />
          </div>
          {priced.gone > 0 && <p className="mt-2 text-sm text-fg-muted" data-testid="cart-some-gone">{t("some_gone")}</p>}
          {priced.short > 0 && (
            <p className="mt-2 text-sm text-text" data-testid="cart-min-short">
              {t("min_short", { sum: formatAgorot(priced.short) })}
            </p>
          )}
        </>
      ) : (
        <p className="text-base text-fg-muted" data-testid="cart-not-orderable">{menu ? t("all_gone") : t("not_taking")}</p>
      )}

      {storageFailed && <p role="status" className="mt-2 text-base text-fg-muted">{tError("generic")}</p>}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        {usable && priced ? (
          <span className="font-semibold tabular-nums" data-testid="cart-total">
            {t(priced.estimate ? "total_estimate" : "total", { sum: formatAgorot(priced.total) })}
          </span>
        ) : (
          <span />
        )}
        <div className="flex items-center gap-2">
          <Button variant="text" size="sm" onClick={() => setStorageFailed(!clearSavedCart(producerId))} data-testid="cart-clear">
            {t("clear")}
          </Button>
          {usable && href && (
            <Link href={href} className={buttonLook("primary", "md")} data-testid="cart-continue">
              {t("continue")}
            </Link>
          )}
        </div>
      </div>
    </section>
  );
}
