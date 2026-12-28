// @ts-check
/**
 * Module:   JoinTypeLinks
 * Purpose:  A row of links to the seven /join/for/<type> pages, at the foot of
 *           /join and of each type page (the type switcher Toast keeps per
 *           concept), so an owner finds the page for her kind of business
 *           and search engines find all of them.
 * Does NOT: decide which types exist (lib/join-types.js does).
 * Related:  app/[locale]/join/for/[type]/page.js
 * History:  MEH-4619 (creation, 21/12/2026).
 */

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { JOIN_TYPES, joinTypePath } from "@/lib/join-types";

/** @param {{ current?: string, align?: "center" | "start" }} props  the slug of the page it sits on */
export default function JoinTypeLinks({ current, align = "center" } = {}) {
  // Sync on purpose (next-intl's useTranslations works in a server
  // component), so the pages that hold it render it in one pass.
  const t = useTranslations("join_types");
  return (
    <nav className={`pb-14 sm:pb-20 ${align === "center" ? "text-center" : ""}`.trim()} aria-labelledby="join-type-links-heading" data-testid="join-type-links">
      <p id="join-type-links-heading" className="text-sm font-medium text-fg-muted mb-4">
        {/* On a type's own page the row offers the others; on /join it introduces all of them. */}
        {current ? t("shared.other_types_heading") : t("shared.by_type_heading")}
      </p>
      <ul className={`flex flex-wrap gap-2 ${align === "center" ? "justify-center" : ""}`.trim()}>
        {JOIN_TYPES.map((type) => (
          <li key={type.slug}>
            <Link
              href={joinTypePath(type.slug)}
              className="inline-flex min-h-touch items-center rounded-full border border-border bg-surface px-4 text-sm font-medium text-text transition-colors duration-fast ease-quart hover:border-primary aria-[current=page]:border-primary aria-[current=page]:text-primary focus-ring"
              aria-current={type.slug === current ? "page" : undefined}
              data-testid="join-type-link"
            >
              {t(`${type.key}.nav_label`)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
