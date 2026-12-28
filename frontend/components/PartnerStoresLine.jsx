// @ts-check
"use client";

/**
 * Module:   PartnerStoresLine
 * Purpose:  On the business page, name the other stores that sell its
 *           products (MEH-3977): «המוצרים נמכרים גם דרך פארמרים, הענתיות ועלה
 *           הביתה». The line of the «איפה קונים» row in BusinessInfo.jsx.
 * Does NOT: link to the stores (names only — no URL is collected).
 * Related:  components/PartnerStoresField.jsx (the editor),
 *           lib/quick-answers.js hasPartnerStores (the gate).
 * History:  MEH-3977 (creation); MEH-4467 (a row's line, no section of its own).
 */

import { useLocale, useTranslations } from "next-intl";
import { listFormat } from "@/lib/intl-cache";

/**
 * @param {{ producer: { partner_stores?: string[], has_physical_location?: boolean, offers_delivery?: boolean } }} props
 */
export default function PartnerStoresLine({ producer }) {
  const t = useTranslations("partner_stores");
  const locale = useLocale();
  const stores = producer.partner_stores || [];
  if (stores.length === 0) return null;
  const list = listFormat(locale, { type: "conjunction" }).format(stores);
  const also = producer.has_physical_location !== false || !!producer.offers_delivery;
  return (
    <span data-testid="partner-stores-line">
      {t(also ? "page_line_also" : "page_line", { stores: list })}
    </span>
  );
}
