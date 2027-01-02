// @ts-check
/**
 * Module:   ShopFacts
 * Purpose:  The facts customers see in a shop now, as a short list above the
 *           two answers on /freshness/confirm.
 * Related:  ./page.js · ./FactRows.jsx · lib/shop-facts-server.js
 * History:  MEH-4467.
 */
import { getTranslations } from "next-intl/server";
import Link from "@/components/ui/Link";
import FactRows from "./FactRows";

/** Rows of a group before «ועוד N», so the two answers stay within reach. */
const ROWS_SHOWN = 3;

/**
 * What customers see in her shop now: hours, delivery and pickup, prices and
 * the phone, one short list, so she answers «הכול נכון» from the facts and not
 * from memory (MEH-4467). Server-rendered; the data comes from page.js.
 *
 * @param {{ facts: { title: string, lines: string[] }[], href: string }} props
 */
export default async function ShopFacts({ facts, href }) {
  const tMore = await getTranslations("admin.copy");
  const tMenu = await getTranslations("account.menu");
  return (
    <div className="mt-6 text-start" data-testid="freshness-facts">
      <dl className="divide-y divide-border border-y border-border">
        {facts.map(({ title, lines }) => (
          <div key={title} className="py-3">
            <dt className="text-sm font-medium text-text">{title}</dt>
            <FactRows lines={lines} moreLabel={tMore("more_screens", { count: lines.length - ROWS_SHOWN })} shown={ROWS_SHOWN} />
          </div>
        ))}
      </dl>
      {/* A new tab: this one no longer has the link's token in its address. */}
      <Link href={href} target="_blank" className="mt-3 inline-flex min-h-touch items-center" data-testid="freshness-shop">
        {tMenu("view_page")}
      </Link>
    </div>
  );
}
