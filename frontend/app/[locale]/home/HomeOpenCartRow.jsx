// @ts-check
"use client";
/**
 * Module:   HomeOpenCartRow
 * Purpose:  The row itself: the business's name and the way back to its order
 *           window. States and rules: HomeOpenCart.jsx, which loads this file
 *           only where the browser holds a cart.
 * Touches:  GET /producers/{id} for the business's name.
 * History:  Refs MEH-4069 (taken out of HomeOpenCart.jsx, 31/12/2026)
 */

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";

import BusinessLink from "@/components/BusinessLink";
import { buttonLook } from "@/components/ui/Button";
import { trackEvent } from "@/lib/analytics";
import { isOnVacation } from "@/lib/availability";
import { isolate } from "@/lib/bidi";
import { openOrderPath } from "@/lib/order-link";
import { producerPath } from "@/lib/producer-path";
import { useOrderBusiness } from "@/lib/use-order-business";
import OpenCartRoom, { ROW, WRAP } from "./HomeOpenCartRoom";

/** @param {any} producer */
const takesOrders = (producer) => Boolean(producer?.takes_site_orders) && !(isOnVacation(producer) && !producer.vacation_until);

/** @param {{ carts: import("@/lib/order-cart-saved").SavedCart[] }} props newest first */
export default function HomeOpenCartRow({ carts }) {
  const t = useTranslations("home.open_cart");
  const tCommon = useTranslations("common");
  const [passed, setPassed] = useState(/** @type {string[]} */ ([]));
  const cart = carts.find(({ producerId }) => !passed.includes(producerId));
  const { data: producer, error } = useOrderBusiness(cart?.producerId);
  const path = takesOrders(producer) ? openOrderPath(producerPath(producer)) : null;
  // Answered, and not a business to order from: on to the cart before it.
  if (cart && !path && (producer !== undefined || error)) setPassed([...passed, cart.producerId]);

  const counted = useRef(false);
  useEffect(() => {
    if (!path || counted.current) return;
    counted.current = true;
    trackEvent("home_cart_shown");
  }, [path]);

  if (!cart) return null;
  if (!path) return <OpenCartRoom />;
  return (
    <section className={WRAP} data-testid="home-open-cart">
      <div className={ROW}>
        <p className="min-w-0 text-base font-medium text-text text-balance line-clamp-2">{t("text", { name: isolate(producer?.name ?? "") })}</p>
        <BusinessLink
          href={path}
          onClick={() => trackEvent("home_cart_clicked")}
          className={`${buttonLook("primary", "md")} w-full shrink-0 sm:w-auto`}
          data-testid="home-open-cart-link"
        >
          {tCommon("continue_order")}
        </BusinessLink>
      </div>
    </section>
  );
}
