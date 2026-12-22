// @ts-check
/** Purpose: The breadcrumb trail «בית › אירועים» on a computer, one owner for every page type (rules below). */
"use client";

import { CaretLeft } from "@phosphor-icons/react";
import { Link } from "@/i18n/navigation";
import { useTranslations } from "next-intl";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch";

/**
 * Module:   Breadcrumb
 * Purpose:  Where a page sits on the site: the trail «בית › אירועים» on a
 *           computer. One owner for every page type, so no page draws a trail
 *           of its own.
 * Does NOT: build the BreadcrumbList JSON-LD (lib/seo.js), which still names
 *           the current page for search engines.
 * History:  MEH-2989 / MEH-3019 (phone: back instead of the trail); MEH-4603
 *           (11/12, the phone rule moved here); 13/12 the trail was removed on
 *           every width (Sapir: it repeated the header, the nav and the h1);
 *           15/12 MEH-3080 (Sapir approved it back from the preview branch),
 *           rebuilt so it no longer repeats what is already on screen.
 *
 * Usage — callers pass the path BELOW home; «בית» is added here:
 *   <Breadcrumb items={[
 *     { href: "/events", label: "אירועים" },
 *     { label: event.title },  // last item = current page, no href
 *   ]} />
 *
 * Rules (one place, so a page cannot forget one):
 *   - «בית» always leads, with one label site-wide (common.breadcrumb.home).
 *   - The current page is NOT drawn: the h1 right under the trail already
 *     says it (Sapir 13/12; Amazon, Etsy and eBay item pages show the path to
 *     the parent only). It stays in the markup for screen readers, as the
 *     last item with aria-current="page" (NN/g: the current page belongs in
 *     the trail), visually hidden.
 *   - No trail when it would show «בית» alone: the logo already says that.
 *   - Desktop only (`hidden lg:block`). On a phone the trail repeats the logo,
 *     the bottom nav and the h1 (NN/g / Baymard), and the way back is the
 *     phone's own Back: Sapir 15/12 removed every «→ חזרה» button (the preview
 *     direction), so nothing is drawn here on a phone.
 *   - `phoneBack` is still accepted and ignored, so callers need no edit.
 *
 * @param {{ items?: { href?: string, label: string }[], className?: string, phoneBack?: boolean }} props
 */
export default function Breadcrumb({ items = [], className = "" }) {
  const t = useTranslations("common.breadcrumb");
  const intent = useIntentPrefetch();
  const trail = [{ href: "/", label: t("home") }, ...items];
  const current = items.length ? trail[trail.length - 1] : null;
  const parents = current ? trail.slice(0, -1) : trail;
  if (parents.length < 2) return null;

  return (
    <nav
      aria-label={t("aria")}
      data-testid="breadcrumb-nav"
      className={`hidden lg:block text-sm text-fg-muted ${className}`}
    >
      <ol className="flex flex-wrap items-center">
        {parents.map((item, i) => (
          <li key={`${item.href || item.label}-${i}`} className="flex items-center">
            {i > 0 && (
              // The caret points the way the trail reads: to the left on a
              // Hebrew page, to the right on an English one. A bare «›» drew
              // pointing back at «בית» on /he (15/12, MEH-3080).
              <CaretLeft
                size={12}
                aria-hidden="true"
                data-testid="breadcrumb-separator"
                className="mx-2 shrink-0 opacity-60 ltr:rotate-180"
              />
            )}
            {item.href ? (
              // MEH-4088: chrome, so no prefetch on sight; the page loads
              // on intent. MEH-2400: 24px minimum box, 44px hit area.
              <Link
                prefetch={false}
                {...intent(item.href)}
                href={item.href}
                className="tap-area inline-flex min-h-[24px] min-w-[24px] items-center justify-center hover:text-primary hover:underline underline-offset-4 transition"
              >
                {item.label}
              </Link>
            ) : (
              <span>{item.label}</span>
            )}
          </li>
        ))}
        {current && (
          <li className="sr-only">
            <span aria-current="page">{current.label}</span>
          </li>
        )}
      </ol>
    </nav>
  );
}
