// @ts-check
"use client";

/**
 * Module:   OrderAccountOffer
 * Purpose:  On the order page of a buyer who ordered as a guest: a short
 *           offer to open an account, so her next orders wait in one place and
 *           she can repeat an order every week (the repeat needs an account,
 *           MEH-3933). After signing up she lands back on the business page.
 * Does NOT: attach this order to the new account: «ההזמנות שלי» reads by
 *           user_id only (backend/app/routers/my_orders_any.py), so the copy
 *           promises only the next orders. Not shown to a signed-in buyer, nor
 *           while sign-in is still being checked (no flash).
 * Related:  app/[locale]/order/[id]/OrderStatusClient.jsx, app/[locale]/register/RegisterClient.jsx
 *           (honours ?redirect=, clamped by lib/safe-redirect.js)
 * History:  MEH-4005 (creation)
 */

import { UserPlus } from "@phosphor-icons/react";
import { useLocale, useTranslations } from "next-intl";

import { Link, getPathname } from "@/i18n/navigation";
import { buttonLook } from "@/components/ui/Button";
import { useOptionalAuth } from "@/lib/auth-context";
import { producerPath } from "@/lib/producer-path";

/** @param {{ producerId: string }} props */
export default function OrderAccountOffer({ producerId }) {
  const t = useTranslations("order_status.account_offer");
  const locale = useLocale();
  const auth = /** @type {any} */ (useOptionalAuth());
  // No provider, still loading, or signed in: nothing to offer.
  if (!auth || auth.loading || auth.user) return null;
  // Back to the business page, not to this order: the order page opens for a
  // guest only with the #t= token, and once signed in it would be a 404.
  // With this locale's prefix: /register's redirect is a plain path, not
  // locale-aware (REUSES: app/[locale]/claim/ClaimClient.jsx backHere).
  // The id path, not the slug: the order carries no slug, and «להזמין שוב»
  // in OrderStatusClient.jsx goes to the same address.
  const back = getPathname({ href: producerPath({ id: producerId }) ?? "/", locale });
  return (
    <div className="rounded-lg border border-border bg-surface p-4 space-y-2" data-testid="order-account-offer">
      <p className="font-semibold text-text">{t("title")}</p>
      <p className="text-sm text-fg-muted">{t("body")}</p>
      <Link href={`/register?redirect=${encodeURIComponent(back)}`} className={`${buttonLook("outlined", "md")} gap-2`} data-testid="order-account-offer-link">
        <UserPlus size={18} aria-hidden="true" />
        {t("cta")}
      </Link>
    </div>
  );
}
