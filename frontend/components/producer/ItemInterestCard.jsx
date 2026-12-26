// @ts-check
"use client";

/**
 * Module:   ItemInterestCard
 * Purpose:  MEH-4623 — «מה מעניין אצלכם» on the insights page: the products
 *           and the gallery photos visitors opened most on the business page in
 *           the last 30 days, five of each at most, most first. Hidden until
 *           someone opened something.
 * Does NOT: count anything (backend services/item_interest.py, fed by
 *           lib/item-clicks.js on the business page) or compare with other
 *           businesses.
 * Related:  app/[locale]/producer/dashboard/insights/page.js (mount point).
 * History:  MEH-4623 (creation).
 */

import { z } from "zod";
import { useTranslations } from "next-intl";
import { Eye } from "@phosphor-icons/react";
import Heading from "@/components/ui/Heading";
import Card from "@/components/ui/Card";
import ProductThumb from "@/components/ui/ProductThumb";

const Interest = z
  .object({
    products: z.array(z.object({ id: z.string(), name: z.string(), clicks: z.number().int().min(1) })).catch([]),
    photos: z.array(z.object({ url: z.string(), clicks: z.number().int().min(1) })).catch([]),
  })
  .catch({ products: [], photos: [] });

/**
 * @param {{ interest?: unknown }} props
 */
export default function ItemInterestCard({ interest }) {
  const t = useTranslations("dashboard.producer.analytics.item_interest");
  const { products, photos } = Interest.parse(interest ?? {});
  if (products.length === 0 && photos.length === 0) return null;

  return (
    <Card as="section" padding="lg" data-testid="insights-item-interest">
      <Heading level={2} size={3} className="flex items-center gap-1.5 font-bold mb-1">
        <Eye size={18} aria-hidden="true" className="text-primary shrink-0" />
        {t("title")}
      </Heading>
      <p className="text-xs text-fg-muted mb-4">{t("intro")}</p>

      {products.length > 0 && (
        <div className="mb-4" data-testid="insights-item-interest-products">
          <Heading level={3} size={4} className="font-semibold mb-2">{t("products_title")}</Heading>
          <ol className="space-y-1.5">
            {products.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 text-sm">
                <span className="text-text truncate own-direction">{p.name}</span>
                <span className="text-fg-muted tabular-nums shrink-0">{t("opens", { count: p.clicks })}</span>
              </li>
            ))}
          </ol>
        </div>
      )}

      {photos.length > 0 && (
        <div data-testid="insights-item-interest-photos">
          <Heading level={3} size={4} className="font-semibold mb-2">{t("photos_title")}</Heading>
          <ol className="flex flex-wrap gap-3">
            {photos.map((ph, i) => (
              <li key={ph.url} className="flex flex-col items-center gap-1">
                <ProductThumb src={ph.url} name={t("photo_alt", { n: i + 1 })} px={64} className="w-16 h-16 rounded-md" />
                <span className="text-xs text-fg-muted tabular-nums">{t("opens", { count: ph.clicks })}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </Card>
  );
}
