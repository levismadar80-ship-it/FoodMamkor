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
 * Look:     a circle beside the pill; with items the whole circle is green and
 *           has a count. Both take the same room, so nothing moves when the browser
 *           learns there is a cart. The fill is decided before the first paint
 *           (lib/prehydration-flags-inline.js); the count comes with React.
 * Motion:   its fill fades in at the tap, as the tabs' fill fades out;
 *           under the finger it swells and its icon fades a little, as the tabs do;
 *           the count jumps when a product lands in the cart
 *           (lib/fly-to-cart.js), never on page load or with reduced motion.
 * History:  MEH-4821 (25/12/2026). The founder asked for the cart at the
 *           bottom, not in the middle and not as one more tab. Precedents:
 *           iOS 26 sets one control apart at the end of the tab bar; Wolt
 *           keeps the basket at the bottom since January 2026.
 */

import { useEffect } from "react";
import { ShoppingCartSimple } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";

import FloatingShape from "@/components/ui/FloatingShadow";
import { surfaceLook } from "@/components/ui/surface-look";
import { Link } from "@/i18n/navigation";
import { trackEvent } from "@/lib/analytics";
import { CART_BADGE_MAX } from "@/lib/cart-badge";
import { useHydrated } from "@/lib/use-client-store";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch";
import { useSavedItemCount } from "@/lib/use-saved-carts";

/** `open`: marked as the open place, from the tap on; not while the account sheet covers the page.
 *  @param {{ current: boolean, open?: boolean, onNavigate?: () => void }} props */
export default function BottomNavCart({ current, open = current, onNavigate }) {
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
    <FloatingShape
      as={Link}
      prefetch={false}
      href="/cart"
      {...(current ? {} : intent("/cart"))}
      onNavigate={onNavigate}
      data-testid="bottom-nav-cart"
      data-filled={count > 0 ? "true" : undefined}
      aria-current={current ? "page" : undefined}
      onClick={() => trackEvent("cart_opened", { from: "bottom_bar", items: count })}
      className={`group pointer-events-auto flex size-[3.75rem] shrink-0 items-center justify-center focus-ring ${open ? "text-text" : "text-fg-muted"}`}
    >
      <span data-nav-cart-fill="" aria-hidden="true"
        className={`nav-open-fill absolute inset-[5px] rounded-full motion-safe:transition-opacity motion-safe:duration-300 motion-safe:ease-[ease] ${open ? "" : "opacity-0"}`} />
      <span
        data-nav-cart-bag=""
        className="relative flex size-[26px] shrink-0 items-center justify-center transition-opacity duration-[120ms] group-active:opacity-60"
      >
        {/* icon-ok: 26, as the tabs beside it */}
        <ShoppingCartSimple size={26} weight={open ? "fill" : "regular"} stroke="currentColor" strokeWidth={4} aria-hidden="true" />
      </span>
      {count > 0 && (
        <span
          aria-hidden="true"
          data-testid="bottom-nav-cart-count"
          className={`${surfaceLook("white", "round", "none")} pointer-events-none absolute -top-1 -start-1 min-w-[18px] min-h-[18px] px-[4px] text-center text-2xs font-semibold leading-tight text-primary ring-1 ring-primary`}
        >
          {count > CART_BADGE_MAX ? `${CART_BADGE_MAX}+` : count}
        </span>
      )}
      {/* No visible word: the drawing of a cart says it (Sapir 28/12). */}
      <span className="sr-only">{t("nav.cart")}</span>
      {count > 0 && <span className="sr-only">{t("nav.cart_items", { count })}</span>}
    </FloatingShape>
  );
}
