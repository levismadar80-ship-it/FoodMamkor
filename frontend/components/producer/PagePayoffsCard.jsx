// @ts-check
"use client";

/**
 * Module:   PagePayoffsCard
 * Purpose:  MEH-4617 — «מה עוד אפשר להוסיף לעמוד» on the insights page: what
 *           the business's page is missing among the things that help people
 *           who reach it (gallery of 3+, a photo on every product, an owner
 *           photo), each with a link to add it and, when the site-wide numbers
 *           are clear, WhatsApp taps per 100 views on pages with it and without.
 *           Hidden when nothing is missing.
 * Does NOT: compare the business with other businesses or rank it (dropped
 *           11/12), or work out the numbers (backend services/page_payoffs.py,
 *           which sends null when the sample is small or the gap unclear).
 * Related:  app/[locale]/producer/dashboard/insights/page.js (mount point) ·
 *           ProfileCompletenessCard (same edit-page anchors).
 * History:  MEH-4617 (creation).
 */

import { z } from "zod";
import { useTranslations } from "next-intl";
import { ImageSquare } from "@phosphor-icons/react";
import { Link as LocaleLink } from "@/i18n/navigation";
import Heading from "@/components/ui/Heading";
import Card from "@/components/ui/Card";
import { buttonLook } from "@/components/ui/Button";
import SmallTitle from "@/components/ui/SmallTitle";

const EDIT = "/producer/dashboard/edit";
/** Same anchors ProfileCompletenessCard deep-links to. */
const HREF = {
  gallery: `${EDIT}#profile-images`,
  product_photos: `${EDIT}#profile-products`,
  owner_photo: `${EDIT}#owner-story`,
};
const KEYS = Object.keys(HREF);

const Item = z.object({
  key: z.string(),
  with_per_100: z.number().nullable().catch(null),
  without_per_100: z.number().nullable().catch(null),
  // product_photos only: products with no photo, out of all public products.
  missing_count: z.number().int().positive().nullable().catch(null),
  total: z.number().int().positive().nullable().catch(null),
});
const Items = z.array(Item).catch([]);

/**
 * What is missing, in words. With counts, «ל-9 מתוך 20 המוצרים אין תמונה»;
 * an older answer without them keeps the general sentence.
 * @param {ReturnType<typeof useTranslations>} t
 * @param {z.infer<typeof Item>} i
 */
function missingLine(t, i) {
  if (i.key !== "product_photos" || i.missing_count == null || i.total == null) {
    return t(`${i.key}.missing`);
  }
  return t("product_photos.missing_counted", {
    scope: i.missing_count >= i.total ? "all" : "some",
    missing: i.missing_count,
    total: i.total,
  });
}

/**
 * @param {{ payoffs?: unknown }} props
 */
export default function PagePayoffsCard({ payoffs }) {
  const t = useTranslations("dashboard.producer.analytics.page_payoffs");
  const items = Items.parse(payoffs ?? []).filter((i) => KEYS.includes(i.key));
  if (items.length === 0) return null;
  const anyNumber = items.some((i) => i.with_per_100 != null && i.without_per_100 != null);

  return (
    <Card as="section" padding="lg" data-testid="insights-page-payoffs">
      <Heading level={2} size={3} className="flex items-center gap-1.5 mb-1">
        <ImageSquare size={18} aria-hidden="true" className="text-primary shrink-0" />
        {t("title")}
      </Heading>
      <p className="text-xs text-fg-muted mb-4">{t("intro")}</p>
      <ul className="space-y-4">
        {items.map((i) => (
          <li key={i.key} data-testid={`insights-page-payoff-${i.key}`}>
            <SmallTitle>{t(`${i.key}.label`)}</SmallTitle>
            <p className="text-xs text-fg-muted">{missingLine(t, i)}</p>
            {i.with_per_100 != null && i.without_per_100 != null && (
              <p className="text-xs text-text mt-1" data-testid={`insights-page-payoff-${i.key}-rate`}>
                {t("rate", { with: i.with_per_100, without: i.without_per_100 })}
              </p>
            )}
            <LocaleLink href={HREF[/** @type {keyof typeof HREF} */ (i.key)]} className={`${buttonLook("outlined", "sm")} mt-2`}>
              {t(`${i.key}.action`)}
            </LocaleLink>
          </li>
        ))}
      </ul>
      {anyNumber && <p className="text-xs text-fg-muted mt-4">{t("footnote")}</p>}
    </Card>
  );
}
