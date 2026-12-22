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
 *           Desktop: before the account, in the action cluster.
 * Icon:     the shopping bag, the same mark as «מקבל הזמנות באתר» on the
 *           cards; the basket is the pill's «הזדמנויות» and would read as it.
 * History:  MEH-4069 follow-up 14/12/2026 (placement study: header icon over
 *           a bottom-nav tab or a floating bar, Sapir «מאשרת»); the badge
 *           moved onto the bag's corner 22/12/2026
 */

import { ShoppingBag } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { useSavedItemCount } from "@/lib/use-saved-carts";

// Bound the visible badge while the accessible label reports the full count.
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
      data-testid="header-cart-link"
      className="relative shrink-0 inline-flex items-center justify-center size-touch rounded-full text-text hover:text-primary transition-colors duration-fast ease-quart focus-ring"
    >
      {/* 22/12: the badge sits on the bag's own corner (a span the size of
        the icon), not on the 44px tap box's corner, where it floated apart
        from the bag. The ring in the header's colour keeps it legible where
        it overlaps the outline. */}
      {/* The name is this hidden text, not an aria-label: axe's
        label-content-name-mismatch (WCAG 2.5.3) flagged an aria-label that
        does not hold the badge's visible digit; the badge stays aria-hidden. */}
      <span className="sr-only">{t("nav.cart_aria", { count })}</span>
      <span className="relative inline-flex">
        <ShoppingBag size={24} aria-hidden="true" />
        {count > 0 && (
          <span
            aria-hidden="true"
            data-testid="header-cart-count"
            className="pointer-events-none absolute -top-2 -end-2.5 min-w-[18px] min-h-[18px] px-[4px] rounded-full bg-primary text-white text-2xs font-semibold leading-tight text-center ring-2 ring-background"
          >
            {count > BADGE_MAX ? `${BADGE_MAX}+` : count}
          </span>
        )}
      </span>
    </Link>
  );
}
