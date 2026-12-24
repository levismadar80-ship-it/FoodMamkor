// @ts-check
import { getTranslations } from "next-intl/server";
import HoursText from "@/components/HoursText";
import Link from "@/components/ui/Link";

/**
 * What customers see in her shop now: hours, delivery and pickup, prices and
 * the phone, one short list, so she answers «הכול נכון» from the facts and not
 * from memory (MEH-4467). Server-rendered; the data comes from page.js.
 *
 * @param {{ facts: { title: string, lines: string[], more: number }[], href: string }} props
 */
export default async function ShopFacts({ facts, href }) {
  const t = await getTranslations("page_freshness");
  return (
    <div className="mt-6 text-start" data-testid="freshness-facts">
      <dl className="divide-y divide-border border-y border-border">
        {facts.map(({ title, lines, more }) => (
          <div key={title} className="py-3">
            <dt className="text-sm font-medium text-text">{title}</dt>
            {lines.map((line, i) => (
              <dd key={i} className="mt-1 text-text break-words"><HoursText text={line} /></dd>
            ))}
            {more > 0 && <dd className="mt-1 text-sm text-fg-muted">{t("more_products", { count: more })}</dd>}
          </div>
        ))}
      </dl>
      <Link href={href} className="mt-3 inline-flex min-h-11 items-center" data-testid="freshness-shop">
        {t("see_shop")}
      </Link>
    </div>
  );
}
