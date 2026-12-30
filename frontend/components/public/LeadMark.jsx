// @ts-check
/**
 * Module:   LeadMark
 * Purpose:  «המוצר המוביל» under the name of the product a business features,
 *           in the look of «הכי מוזמן»: plain text, no tinted pill (Sapir 30/12).
 * Does NOT: pick the product (lib/signature-product.js).
 * Related:  MostOrderedMark.jsx · ProductRow.jsx (rows) · ProductPhotoGrid.jsx (photos)
 * History:  30/12 (creation, MEH-4467)
 */

import { useTranslations } from "next-intl";

/** @param {{ show: boolean }} props `show`: false when no other product stands beside it. */
export default function LeadMark({ show }) {
  const t = useTranslations();
  if (!show) return null;
  return <p className="mt-0.5 text-xs font-semibold text-primary">{t("producer.detail.sections.products.signature_label")}</p>;
}
