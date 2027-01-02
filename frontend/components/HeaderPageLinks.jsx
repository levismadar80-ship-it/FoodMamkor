// @ts-check
"use client";
/**
 * Module:   HeaderPageLinks
 * Purpose:  «גלו» and «מפה» beside the logo in the header, from md up (the
 *           phone has them in BottomNav).
 * Depends:  lib/use-main-links.js: the same links, names and icons as the
 *           phone's bar; lib/nav-registry.js: its `row` items, in REQUIRED_NAV order.
 * Used by:  components/Header.jsx.
 * History:  taken out 11/12 (MEH-3080), back 31/12/2026, with the phone's icons since
 *           02/01/2027 (Sapir); the floating map button left then.
 */
import { Link } from "@/i18n/navigation";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch";
import { useMainLinks } from "@/lib/use-main-links";
import { NAV_ITEMS, REQUIRED_NAV } from "@/lib/nav-registry";

const HEADER_ROW = REQUIRED_NAV.filter((id) => NAV_ITEMS.find((item) => item.id === id)?.surfaces.header?.row);

export default function HeaderPageLinks({ user, pathname }) {
  const intent = useIntentPrefetch();
  const links = useMainLinks("header", { order: HEADER_ROW, user, pathname });
  return (
    <div className="hidden shrink-0 items-center gap-2 md:flex lg:ms-4 lg:gap-1" data-testid="header-page-links">
      {links.map(({ id, href, Icon, label, active }) => (
        <Link key={id} prefetch={false} href={href} {...(active ? {} : intent(href))}
          aria-current={active ? "page" : undefined}
          className={`focus-ring inline-flex min-h-touch min-w-touch items-center justify-center gap-1 whitespace-nowrap rounded-full px-1 text-base transition-colors duration-fast ease-quart hover:text-primary lg:gap-1.5 lg:px-2 ${active ? "font-semibold text-primary" : "text-text"}`}>
          <Icon size={20} weight={active ? "fill" : "regular"} aria-hidden="true" />
          {label}
        </Link>
      ))}
    </div>
  );
}
