// @ts-check
"use client";
/**
 * Module:   HomeOpenCart
 * Purpose:  One row on the home page for a cart she started and did not send:
 *           whose it is, and the way back to its order window. Guests too.
 * Touches:  browser localStorage through lib/use-saved-carts.js, and
 *           GET /producers/{id} for the business's name.
 * Does NOT: list every cart (/cart does) or check the menu: the business page
 *           does that when the cart opens.
 * States:   server HTML: the row's room, shown before the first paint only
 *           where this browser holds a cart (html[data-has-cart]) · 0 carts:
 *           nothing · 1 or many: the one changed last that can be ordered: a
 *           business that can't be read, stopped taking orders here or is on a
 *           vacation with no return date is passed over · none left: nothing.
 * Related:  HomeOrderAgain.jsx (the row after it), docs/decisions/ADR-046
 * History:  Refs MEH-4069 (creation, 30/12/2026, Sapir «כל ארבע התוספות»)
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
import { useHydrated } from "@/lib/use-client-store";
import { useOrderBusiness } from "@/lib/use-order-business";
import { useSavedCarts } from "@/lib/use-saved-carts";

const WRAP = "max-w-7xl mx-auto px-4 pt-4";
// One height for the empty room and the row, so nothing below moves. On a
// phone the button is under the text: beside it, the business's name was cut.
const ROW = "min-h-[134px] sm:min-h-[84px] rounded-md border border-border bg-background px-4 py-3 flex flex-col justify-between gap-3 sm:flex-row sm:items-center sm:gap-4";

/** @param {any} producer */
const takesOrders = (producer) => Boolean(producer?.takes_site_orders) && !(isOnVacation(producer) && !producer.vacation_until);

export default function HomeOpenCart() {
  const t = useTranslations("home.open_cart");
  const tCommon = useTranslations("common");
  const hydrated = useHydrated();
  // Newest first; a cart whose every line left the menu is not one to go back to.
  const [passed, setPassed] = useState(/** @type {string[]} */ ([]));
  const cart = useSavedCarts().find(({ producerId, picks, off }) => !passed.includes(producerId) && Object.keys(picks).some((key) => !off.includes(key)));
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

  if (hydrated && !cart) return null;
  if (!hydrated || !path) {
    return (
      <div className={`${WRAP} ${hydrated ? "" : "home-open-cart-room"}`} aria-hidden="true" data-testid="home-open-cart-room">
        <div className={ROW} />
      </div>
    );
  }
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
