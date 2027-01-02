// @ts-check
/**
 * Module:   AdminProductDiscounts
 * Purpose:  The admin analytics card «הנחות על מוצרים»: how many live
 *           businesses give a discount on a product now, and of which kind.
 * Does NOT: fetch or count. The numbers come from `GET /admin/analytics`
 *           (`product_discounts`, backend/app/services/admin_dashboard.py),
 *           read by the page.
 * Related:  components/dashboard/ProductDiscountField.jsx (where a business
 *           sets one).
 * History:  27/12/2026, refs MEH-4896 (creation).
 */
"use client";

import { useTranslations } from "next-intl";
import Heading from "@/components/ui/Heading";
import Card from "@/components/ui/Card";
import { PRODUCT_DISCOUNT_KINDS } from "@/lib/server-lists";

/**
 * @param {{ discounts?: { live_businesses?: number, businesses?: number, sale?: number, set?: number, percent?: number } }} props
 */
export default function AdminProductDiscounts({ discounts = {} }) {
  const t = useTranslations("admin.analytics");
  const tKind = useTranslations("settings.products.discount");
  const count = discounts.businesses || 0;
  return (
    <Card padding="lg" data-testid="admin-product-discounts">
      <Heading level={2} size={4} variant="sans">{t("discounts_title")}</Heading>
      <p className="text-xs text-muted mt-1 mb-3">{t("discounts_hint")}</p>
      {count === 0 ? (
        <p className="text-sm text-muted">{t("discounts_empty")}</p>
      ) : (
        <>
          <p className="text-sm mb-3">{t("discounts_total", { count, all: discounts.live_businesses || 0 })}</p>
          <ul className="space-y-1.5 text-sm">
            {PRODUCT_DISCOUNT_KINDS.map((kind) => (
              <li key={kind} className="flex justify-between gap-3 border-b border-border pb-1.5">
                {/* The name the business sees when it picks a discount. */}
                <span>{tKind(`${kind}_label`)}</span>
                <span className="text-muted shrink-0">{discounts[kind] || 0}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}
