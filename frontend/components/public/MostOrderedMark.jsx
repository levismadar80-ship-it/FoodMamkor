// @ts-check
/**
 * Module:   MostOrderedMark
 * Purpose:  «הכי מוזמן» under a product's name on a business page, from the
 *           orders the business took in the last 60 days.
 * Does NOT: pick the products (lib/product-menu-filter.js mostOrderedIds) or
 *           count orders (backend services/popular_products.py).
 * Related:  ProducerSections.jsx (rows) · ProductPhotoGrid.jsx (photos)
 * History:  MEH-4863 (creation) · 30/12 in the light green label (MEH-4467, Sapir)
 */

import { useTranslations } from "next-intl";

import Badge from "@/components/ui/Badge";

/** @param {{ show: boolean }} props `show`: false for a product that is sold out or not in the set. */
export default function MostOrderedMark({ show }) {
  const t = useTranslations("producer.detail.sections.products");
  if (!show) return null;
  return <p className="mt-1 flex" data-testid="product-most-ordered"><Badge variant="soft" size="text">{t("most_ordered")}</Badge></p>;
}
