// @ts-check
"use client";

import { Link } from "@/i18n/navigation";
import { useTranslations } from "next-intl";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch";
import HistoryBackLink from "@/components/HistoryBackLink";

/**
 * Module:   Breadcrumb
 * Purpose:  RTL breadcrumb trail on a computer; on a phone, the shared
 *           «→ חזרה» (HistoryBackLink) in its place (MEH-4603).
 *
 * RTL-friendly breadcrumb trail.
 *
 * Usage:
 *   <Breadcrumb items={[
 *     { href: "/", label: "בית" },
 *     { href: "/events", label: "אירועים" },
 *     { label: event.title },  // last item = current page, no href
 *   ]} />
 *
 * The phone rule lives HERE, not in each page (Sapir 11/12: «/producers»
 * still showed «בית › כל בתי העסק» on a phone because the rule of MEH-2989 /
 * MEH-3019 had been written into four pages one by one, and eight others never
 * got it). So:
 *   - the trail is desktop only (`hidden lg:block`), always. On a phone every
 *     crumb repeats something already on screen (logo, bottom nav, the h1);
 *   - a phone gets the shared «→ חזרה» (HistoryBackLink, `lg:hidden`) in its
 *     place, shown only when a page of the site is behind this one.
 * A page that already renders its own back control (the business page with
 * its «חזרה למפה» logic, event / experience / group-buy pages whose «→ חזרה»
 * shows on every width) passes `phoneBack={false}`, so there is never two.
 * `className` reaches only the `<nav>`; the phone back link is not moved by it.
 * Big sites: NN/g (mobile: show the last level or two, Best Buy links only the
 * parent); eBay's design system collapses every parent on small web screens;
 * native apps use a back action, not a trail.
 *
 * @param {{ items?: { href?: string, label: string }[], className?: string, phoneBack?: boolean }} props
 */
export default function Breadcrumb({
  items = [],
  className = "",
  phoneBack = true,
}) {
  const t = useTranslations("common.breadcrumb");
  const intent = useIntentPrefetch();
  if (!items.length) return null;

  return (
    <>
      {phoneBack && <HistoryBackLink className="lg:hidden mb-2" />}
      <nav
        aria-label={t("aria")}
        data-testid="breadcrumb-nav"
        className={`hidden lg:block text-sm text-fg-muted ${className}`}
      >
        <ol className="flex flex-wrap items-center gap-x-1">
          {items.map((item, i) => {
            const isLast = i === items.length - 1;
            // MEH-2400: linked crumbs get a 24×24 minimum box (WCAG 2.5.8). The
            // one-glyph "בית" crumb measured 20×20 inside text-sm; the box
            // grows, the type does not.
            return (
              <li key={`${item.label}-${i}`} className="flex items-center">
                {item.href && !isLast ? (
                  // MEH-4088: chrome, so no prefetch on sight. Prefetching «בית» from
                  // /producers pulled the home page's RSC and JS (~137 KB, measured
                  // 02/12) into every load; the house pattern loads it on intent.
                  <Link
                    prefetch={false}
                    {...intent(item.href)}
                    href={item.href}
                    className="tap-area inline-flex min-h-[24px] min-w-[24px] items-center justify-center hover:text-primary transition"
                  >
                    {item.label}
                  </Link>
                ) : (
                  <span
                    className={isLast ? "text-text font-medium" : ""}
                    aria-current={isLast ? "page" : undefined}
                  >
                    {item.label}
                  </span>
                )}
                {!isLast && (
                  <span className="mx-2 opacity-60" aria-hidden="true">
                    ›
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </nav>
    </>
  );
}
