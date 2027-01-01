// @ts-check
"use client";
/**
 * Module:   HeaderPageLinks
 * Purpose:  «גלו» and «מפה» beside the logo in the header, from md up (the
 *           phone has them in BottomNav).
 * Depends:  lib/nav-registry.js: its `row` items, in REQUIRED_NAV order.
 * Used by:  components/Header.jsx.
 * History:  taken out 11/12 (MEH-3080), back 31/12/2026 (Sapir).
 */
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch";
import { useListMap } from "@/lib/card-view";
import { NAV_ITEMS, orderedForSurface, REQUIRED_NAV } from "@/lib/nav-registry";

const HEADER_ROW = REQUIRED_NAV.filter((id) => NAV_ITEMS.find((item) => item.id === id)?.surfaces.header?.row);

export default function HeaderPageLinks({ user, pathname }) {
  const t = useTranslations();
  const intent = useIntentPrefetch();
  const listMap = useListMap();
  const state = { signedIn: !!user, role: user?.role ?? null };
  return (
    <div className="hidden shrink-0 items-center md:flex lg:ms-4 lg:gap-1" data-testid="header-page-links">
      {orderedForSurface("header", state, HEADER_ROW).map(({ item, surface }) => {
        const current = pathname === item.href;
        // Over a list, its own businesses on the map, as the bottom bar's tab.
        const href = (item.id === "map" && listMap) || item.href;
        return (
          <Link key={item.id} prefetch={false} href={href} {...(current ? {} : intent(href))}
            aria-current={current ? "page" : undefined}
            className={`focus-ring inline-flex min-h-touch min-w-touch items-center justify-center whitespace-nowrap rounded-full px-1 text-base transition-colors duration-fast ease-quart hover:text-primary lg:px-2 ${current ? "font-semibold text-primary" : "text-text"}`}>
            {t(surface.labelKey)}
          </Link>
        );
      })}
    </div>
  );
}
