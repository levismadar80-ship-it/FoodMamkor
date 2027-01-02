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
import { PRODUCT_DISCOUNT_KINDS } from "@/lib/server-lists";
import AdminCountList from "@/components/admin/AdminCountList";

/**
 * @param {{ discounts?: { live_businesses?: number, businesses?: number, sale?: number, set?: number, percent?: number } }} props
 */
export default function AdminProductDiscounts({ discounts = {} }) {
  const t = useTranslations("admin.analytics");
  const tKind = useTranslations("settings.products.discount");
  const count = discounts.businesses || 0;
  return (
    <AdminCountList testId="admin-product-discounts" title={t("discounts_title")} hint={t("discounts_hint")} empty={count === 0 ? t("discounts_empty") : null}
      total={t("discounts_total", { count, all: discounts.live_businesses || 0 })}
      // The name the business sees when it picks a discount.
      rows={PRODUCT_DISCOUNT_KINDS.map((kind) => ({ key: kind, name: tKind(`${kind}_label`), count: discounts[kind] || 0 }))} />
  );
}
