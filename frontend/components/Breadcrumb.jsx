// @ts-check
"use client";

import { Link } from "@/i18n/navigation";
import { useTranslations } from "next-intl";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch";

/** Desktop hierarchy; mobile uses the system Back and the site's navigation.
 * @param {{ items?: { href?: string, label: string }[], className?: string, phoneBack?: boolean }} props
 */
export default function Breadcrumb({
  items = [],
  className = "",
}) {
  const t = useTranslations("common.breadcrumb");
  const intent = useIntentPrefetch();
  if (!items.length) return null;

  return (
    <>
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
