// @ts-check
"use client";
/**
 * Module:   BottomNavCart
 * Purpose:  The phone's way to /cart: a round button of its own at the end of
 *           the bottom bar, apart from the tabs, with the number of items.
 * Touches:  browser localStorage through lib/use-saved-carts.js (read only);
 *           the `data-has-cart` flag on <html>.
 * Does NOT: hold or add up a cart: each business keeps its own
 *           (lib/order-cart-saved.js) and /cart lists them.
 * Look:     empty = a ring with a green bag; with items = filled green and a
 *           count. Both take the same room, so nothing moves when the browser
 *           learns there is a cart. The fill is decided before the first paint
 *           (lib/prehydration-flags-inline.js); the count comes with React.
 * Raised:   the circle rises above the bar because it overflows the link from
 *           its end (justify-end). The link itself is never raised: its empty
 *           corners would take taps meant for the card under them (spec 71).
 * Motion:   the count jumps when a product lands in the cart
 *           (lib/fly-to-cart.js), never on page load or with reduced motion.
 * History:  MEH-4821 (25/12/2026). The founder asked for the cart at the
 *           bottom, not in the middle and not as one more tab. Precedents:
 *           iOS 26 sets one control apart at the end of the tab bar; Wolt
 *           keeps the basket at the bottom since January 2026.
 */

import { useEffect } from "react";
import { ShoppingCartSimple } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { trackEvent } from "@/lib/analytics";
import { CART_BADGE_MAX } from "@/lib/cart-badge";
import { useHydrated } from "@/lib/use-client-store";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch";
import { useSavedItemCount } from "@/lib/use-saved-carts";

/** @param {{ current: boolean, labelClassName: string }} props */
export default function BottomNavCart({ current, labelClassName }) {
  const t = useTranslations();
  const count = useSavedItemCount();
  const hydrated = useHydrated();
  const intent = useIntentPrefetch(); // MEH-3628, as on the tabs
  // From here on React knows the cart; the flag must not keep the button
  // green after the last item is taken out.
  useEffect(() => {
    if (hydrated && count === 0) document.documentElement.removeAttribute("data-has-cart");
  }, [hydrated, count]);

  return (
    <Link
      prefetch={false}
      href="/cart"
      {...(current ? {} : intent("/cart"))}
      data-testid="bottom-nav-cart"
      data-filled={count > 0 ? "true" : undefined}
      aria-current={current ? "page" : undefined}
      onClick={() => trackEvent("cart_opened", { from: "bottom_bar", items: count })}
      className={`relative flex w-14 shrink-0 flex-col items-center justify-end gap-0.5 rounded-lg pb-1 focus-ring ${current ? "text-text" : "text-fg-muted"}`}
    >
      <span
        data-nav-cart-bag=""
        className={`relative flex size-10 shrink-0 items-center justify-center rounded-full border border-primary/40 bg-surface text-primary transition-colors duration-fast ease-quart motion-reduce:transition-none ${
          current ? "ring-2 ring-primary ring-offset-2 ring-offset-background" : ""
        }`}
      >
        <ShoppingCartSimple size={20} aria-hidden="true" />
        {count > 0 && (
          <span
            aria-hidden="true"
            data-testid="bottom-nav-cart-count"
            className="pointer-events-none absolute -top-1 -start-2 min-w-[18px] min-h-[18px] rounded-full bg-surface px-[4px] text-center text-2xs font-semibold leading-tight text-primary ring-1 ring-primary"
          >
            {count > CART_BADGE_MAX ? `${CART_BADGE_MAX}+` : count}
          </span>
        )}
      </span>
      {/* The name starts with the visible word (WCAG 2.5.3). */}
      <span className={`shrink-0 ${labelClassName} ${current ? "font-semibold" : ""}`}>{t("nav.cart")}</span>
      {count > 0 && <span className="sr-only">{t("nav.cart_items", { count })}</span>}
    </Link>
  );
}
