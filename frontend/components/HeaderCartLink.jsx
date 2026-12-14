// @ts-check
"use client";
/**
 * Module:   HeaderCartLink
 * Purpose:  The header's link to /cart («העגלות שלי»), with a badge of how
 *           many items wait in the carts saved in this browser.
 * Touches:  browser localStorage through lib/use-saved-carts.js (read only).
 * Does NOT: hold a cart. Each business keeps its own (lib/order-cart-saved.js);
 *           there is no shared cart across businesses, on purpose (Wolt keeps
 *           one basket per venue; each business approves its own order).
 * Layout:   always drawn, so the header's controls are the same on the first
 *           frame and after it (rule 44, spec 57); only the badge waits for
 *           the browser, and it sits over the icon without moving anything.
 *           Phone: last in the row (the inline end), after the search field.
 *           Desktop: first in the action cluster.
 * Icon:     the shopping bag, the same mark as «מקבל הזמנות באתר» on the
 *           cards; the basket is the pill's «הזדמנויות» and would read as it.
 * History:  MEH-4069 follow-up 14/12/2026 (placement study: header icon over
 *           a bottom-nav tab or a floating bar, Sapir «מאשרת»)
 */

import { ShoppingBag } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { useSavedItemCount } from "@/lib/use-saved-carts";

// A badge wider than two digits pushes into the search field on a phone.
// The link is 40px below md (.tap-area keeps the hit area at 44): at 44 the
// search pill cut «חיפוש» at a 360px screen (measured 14/12).
const BADGE_MAX = 99;

export default function HeaderCartLink() {
  // The root namespace, as every other header link reads it (NavRegistryParity
  // compares the rendered label with the registry's full key).
  const t = useTranslations();
  const count = useSavedItemCount();
  return (
    <Link
      prefetch={false}
      href="/cart"
      aria-label={t("nav.cart_aria", { count })}
      data-testid="header-cart-link"
      className="tap-area relative order-last md:order-none shrink-0 inline-flex items-center justify-center w-10 h-10 md:w-11 md:h-11 rounded-full text-text hover:text-primary transition-colors duration-fast ease-quart focus-ring"
    >
      <ShoppingBag size={24} aria-hidden="true" />
      {count > 0 && (
        <span
          aria-hidden="true"
          data-testid="header-cart-count"
          className="absolute top-0.5 end-0 min-w-[18px] h-[18px] px-1 rounded-full bg-primary text-white text-2xs font-semibold leading-[18px] text-center"
        >
          {count > BADGE_MAX ? `${BADGE_MAX}+` : count}
        </span>
      )}
    </Link>
  );
}
