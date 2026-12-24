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
  const tImport = await getTranslations("auth.register.producer.import");
  const tMenu = await getTranslations("account.menu");
  return (
    <div className="mt-6 text-start" data-testid="freshness-facts">
      <dl className="divide-y divide-border border-y border-border">
        {facts.map(({ title, lines, more }) => (
          <div key={title} className="py-3">
            <dt className="text-sm font-medium text-text">{title}</dt>
            {lines.map((line, i) => (
              <dd key={i} className="mt-1 text-text break-words"><HoursText text={line} /></dd>
            ))}
            {more > 0 && <dd className="mt-1 text-sm text-fg-muted">{tImport("preview_more", { count: more })}</dd>}
          </div>
        ))}
      </dl>
      {/* A new tab: this one no longer has the link's token in its address. */}
      <Link href={href} target="_blank" className="mt-3 inline-flex min-h-11 items-center" data-testid="freshness-shop">
        {tMenu("view_page")}
      </Link>
    </div>
  );
}
